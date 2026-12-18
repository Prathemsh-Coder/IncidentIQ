import { Router, type Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { priorities, stages } from "../domain.ts";
import { Service, Incident } from "./models.ts";
import { monitorEnabled } from "./monitor.ts";

export const workspace = Router();
const page = z.object({
  after: z
    .string()
    .regex(/^[0-9a-f]{24}$/i)
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(100),
});
const filters = page.extend({
  status: z.enum([...stages, "Active", "All"]).default("All"),
  severity: z.enum(priorities).optional(),
  q: z.string().trim().max(120).optional(),
});
function sendPage(res: Response, rows: { _id: unknown }[], limit: number) {
  if (rows.length > limit)
    res.set("X-Next-Cursor", String(rows[limit - 1]!._id));
  res.json(rows.slice(0, limit));
}

workspace.get("/services", async (req, res) => {
  const { after, limit } = page.parse(req.query);
  const accountId = new mongoose.Types.ObjectId(res.locals.accountId);
  const services = Service.find({
    accountId,
    ...(after ? { _id: { $lt: after } } : {}),
  })
    .sort({ _id: -1 })
    .limit(limit + 1)
    .select(
      req.query.checks === "1" ? "name endpoint checks" : "name endpoint",
    );
  if (req.query.health === "1" && req.query.checks !== "1")
    services.slice("checks", -1);
  if (req.query.health === "1") services.select("registeredEndpoint");
  const rows = await services.lean();
  if (req.query.health !== "1") return sendPage(res, rows, limit);
  const ids = rows.map((s) => s._id);
  const counts = await Incident.aggregate([
    {
      $match: {
        accountId,
        status: { $ne: "Resolved" },
        services: { $in: ids },
      },
    },
    { $unwind: "$services" },
    {
      $group: {
        _id: "$services",
        active: { $sum: 1 },
        highest: { $min: "$severity" },
      },
    },
  ]);
  const byId = new Map(counts.map((row) => [String(row._id), row]));
  sendPage(
    res,
    rows.map((s) => {
      const stats = byId.get(String(s._id));
      return {
        ...s,
        paused: !!s.endpoint && !monitorEnabled(s),
        active: stats?.active ?? 0,
        health: !stats
          ? "Operational"
          : stats.highest === "P0"
            ? "Outage"
            : "Degraded",
      };
    }),
    limit,
  );
});

export async function withNames<
  T extends { services: mongoose.Types.ObjectId[] },
>(rows: T[], accountId: string) {
  const ids = rows.flatMap((i) => i.services);
  const services = await Service.find({ accountId, _id: { $in: ids } })
    .select("name")
    .lean();
  const names = new Map(services.map((s) => [String(s._id), s.name]));
  return rows.map((i) => ({
    ...i,
    serviceNames: i.services.map((id) => names.get(String(id))).filter(Boolean),
  }));
}
workspace.get("/incidents", async (req, res) => {
  const { after, limit, status, severity, q } = filters.parse(req.query);
  const accountId = res.locals.accountId;
  const anchor = after
    ? await Incident.findOne({ accountId, _id: after })
        .select("createdAt")
        .lean()
    : null;
  if (after && !anchor)
    return res.status(400).json({ error: "Invalid incident cursor." });
  const match: Record<string, unknown> = { accountId };
  if (status !== "All")
    match.status = status === "Active" ? { $ne: "Resolved" } : status;
  if (severity) match.severity = severity;
  if (anchor)
    match.$or = [
      { createdAt: { $lt: anchor.createdAt } },
      { createdAt: anchor.createdAt, _id: { $lt: anchor._id } },
    ];
  if (q) {
    const pattern = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const ids = await Service.distinct("_id", { accountId, name: pattern });
    match.$and = [
      {
        $or: [
          { title: pattern },
          { owner: pattern },
          { severity: pattern },
          { status: pattern },
          { services: { $in: ids } },
        ],
      },
    ];
  }
  const rows = await Incident.find(match)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .select("-timeline -accountId")
    .lean();
  sendPage(res, await withNames(rows, accountId), limit);
});

// Local midnight boundaries come from the browser so DST days need not be 24 hours.
workspace.get("/overview", async (req, res) => {
  const boundaries = z
    .array(z.coerce.number().int().min(0).max(8640000000000000))
    .length(8)
    .refine((values) => values.every((n, i) => !i || n > values[i - 1]!))
    .parse(String(req.query.days ?? "").split(","))
    .map((n) => new Date(n));
  const accountId = new mongoose.Types.ObjectId(res.locals.accountId);
  const [total, monitored, results] = await Promise.all([
    Service.countDocuments({ accountId }),
    Service.exists({ accountId, endpoint: { $exists: true } }),
    Incident.aggregate([
      { $match: { accountId } },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: null,
                active: {
                  $sum: { $cond: [{ $ne: ["$status", "Resolved"] }, 1, 0] },
                },
                critical: {
                  $sum: {
                    $cond: [
                      {
                        $and: [
                          { $eq: ["$severity", "P0"] },
                          { $ne: ["$status", "Resolved"] },
                        ],
                      },
                      1,
                      0,
                    ],
                  },
                },
                duration: {
                  $avg: { $subtract: ["$resolvedAt", "$createdAt"] },
                },
              },
            },
          ],
          affected: [
            { $match: { status: { $ne: "Resolved" } } },
            { $unwind: "$services" },
            { $group: { _id: "$services" } },
            { $count: "count" },
          ],
          days: [
            {
              $match: {
                createdAt: { $gte: boundaries[0], $lt: boundaries[7] },
              },
            },
            { $bucket: { groupBy: "$createdAt", boundaries } },
          ],
        },
      },
    ]),
  ]);
  const result = results[0];
  const totals = result.totals[0];
  const days = new Map(
    result.days.map((d: { _id: Date; count: number }) => [
      d._id.getTime(),
      d.count,
    ]),
  );
  res.json({
    total,
    monitored: Boolean(monitored),
    healthy: total - (result.affected[0]?.count ?? 0),
    active: totals?.active ?? 0,
    critical: totals?.critical ?? 0,
    mttr: totals?.duration == null ? null : Math.round(totals.duration / 60000),
    days: boundaries
      .slice(0, 7)
      .map((date) => ({ date, count: days.get(date.getTime()) ?? 0 })),
  });
});
