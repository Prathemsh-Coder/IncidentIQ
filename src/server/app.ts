import express, { type ErrorRequestHandler } from "express";
import { z } from "zod";
import { nextStage, priorities, stages } from "../domain.ts";
import { Incident, Service } from "./models.ts";
import helmet from "helmet";
import mongoose from "mongoose";
import { auth, requireSession } from "./auth.ts";
import { monitor, targets, demoHealth } from "./monitor.ts";
import { createDrain } from "./drain.ts";

const id = z
  .string()
  .regex(/^[0-9a-f]{24}$/i, "Invalid record ID")
  .toLowerCase();
const note = z.string().trim().min(1, "Enter an update").max(1000);
const report = z.strictObject({
  title: z.string().trim().min(3).max(120),
  owner: z.string().trim().min(1).max(60),
  severity: z.enum(priorities),
  services: z
    .array(id)
    .min(1)
    .max(25)
    .refine((ids) => new Set(ids).size === ids.length, "Duplicate service"),
  note,
});
const update = z.strictObject({
  expectedStatus: z.enum(stages),
  status: z.enum(stages),
  note,
});

export const app = express();
app.disable("x-powered-by");
if (process.env.RENDER === "true") app.set("trust proxy", 1);
app.use(
  helmet({
    contentSecurityPolicy:
      process.env.NODE_ENV === "production" ? undefined : false,
  }),
);
app.get("/api/monitor/demo/health", demoHealth);
export const drain = createDrain();
app.use(drain.middleware);
app.get("/healthz", (_req, res) =>
  res.sendStatus(mongoose.connection.readyState === 1 ? 200 : 503),
);
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.method === "POST" && !req.is("application/json"))
    return res.status(415).json({ error: "JSON required." });
  next();
});
app.use(express.json({ limit: "24kb" }));
app.use("/api/auth", auth);
app.use("/api", requireSession);
app.get("/api/auth/me", (_req, res) => res.json({ email: res.locals.email }));
app.use("/api/monitor", monitor);
const pageSize = 100;
function pageFilter(accountId: string, after: unknown) {
  return {
    accountId,
    ...(after === undefined ? {} : { _id: { $lt: id.parse(after) } }),
  };
}
function sendPage(res: express.Response, rows: { _id: unknown }[]) {
  if (rows.length > pageSize)
    res.set("X-Next-Cursor", String(rows[pageSize - 1]!._id));
  res.json(rows.slice(0, pageSize));
}
app.get("/api/services", async (req, res) => {
  const rows = await Service.find(
    pageFilter(res.locals.accountId, req.query.after),
  )
    .sort({ _id: -1 })
    .limit(pageSize + 1)
    .select(req.query.checks === "1" ? "name endpoint checks" : "name endpoint")
    .lean();
  sendPage(res, rows);
});
app.post("/api/services", async (req, res) => {
  const data = z
    .strictObject({
      name: z.string().trim().min(2).max(60),
      endpoint: z.enum(targets).optional(),
    })
    .parse(req.body);
  res
    .status(201)
    .json(await Service.create({ ...data, accountId: res.locals.accountId }));
});
app.get("/api/incidents", async (req, res) => {
  const rows = await Incident.find(
    pageFilter(res.locals.accountId, req.query.after),
  )
    .sort({ _id: -1 })
    .limit(pageSize + 1)
    .select("-timeline -accountId")
    .lean();
  sendPage(res, rows);
});
app.get("/api/activity", async (_req, res) => {
  // No incident can contribute more than five events to the global top five.
  res.json(
    await Incident.aggregate([
      {
        $match: {
          accountId: new mongoose.Types.ObjectId(res.locals.accountId),
        },
      },
      { $project: { title: 1, event: { $slice: ["$timeline", -5] } } },
      { $unwind: { path: "$event", includeArrayIndex: "sequence" } },
      { $sort: { "event.at": -1, _id: -1, sequence: -1 } },
      { $limit: 5 },
      { $unset: "sequence" },
    ]),
  );
});
app.get("/api/incidents/:id", async (req, res) => {
  const incident = await Incident.findOne({
    _id: id.parse(req.params.id),
    accountId: res.locals.accountId,
  })
    .select("-accountId")
    .lean();
  if (!incident) return res.status(404).json({ error: "Incident not found." });
  res.json(incident);
});
app.post("/api/incidents", async (req, res) => {
  const { note, ...fields } = report.parse(req.body);
  const count = await Service.countDocuments({
    accountId: res.locals.accountId,
    _id: { $in: fields.services },
  });
  if (count !== fields.services.length)
    return res.status(422).json({ error: "Select existing services only." });
  const now = new Date();
  const status = stages[0];
  res.status(201).json(
    await Incident.create({
      ...fields,
      accountId: res.locals.accountId,
      status,
      createdAt: now,
      timeline: [{ note, at: now, status }],
    }),
  );
});
app.post("/api/incidents/:id/updates", async (req, res) => {
  const _id = id.parse(req.params.id);
  const { expectedStatus, status, note } = update.parse(req.body);
  const current = await Incident.findOne({
    _id,
    accountId: res.locals.accountId,
  })
    .select("status activeMonitor")
    .lean();
  if (!current) return res.status(404).json({ error: "Incident not found." });
  // A second editor might submit an already completed transition. Without
  // its original status, that request would look like a same-status note.
  if (current.status !== expectedStatus)
    return res
      .status(409)
      .json({
        error:
          "This incident changed. Reopen it to review the latest status before saving.",
      });
  if (
    current.status === "Resolved" ||
    (current.activeMonitor && status === "Resolved") ||
    (status !== current.status && status !== nextStage(current.status))
  ) {
    return res
      .status(409)
      .json({ error: "Invalid transition. Refresh to see the latest status." });
  }
  const at = new Date();
  // Compare and update atomically so concurrent transitions cannot overwrite each other.
  const saved = await Incident.findOneAndUpdate(
    {
      _id,
      accountId: res.locals.accountId,
      status: expectedStatus,
      // Reserve space for every remaining transition, including recovery.
      ...(status === current.status
        ? { "timeline.499": { $exists: false } }
        : {}),
    },
    {
      $set: status === "Resolved" ? { status, resolvedAt: at } : { status },
      $push: { timeline: { note, at, status } },
    },
    { returnDocument: "after", runValidators: true },
  );
  if (!saved)
    return res.status(409).json({
      error:
        status === current.status
          ? "Status changed or the 500-event note limit was reached. Refresh or advance the status."
          : "Status changed. Refresh and retry.",
    });
  res.json(saved);
});
app.use("/api", (_req, res) =>
  res.status(404).json({ error: "Unknown endpoint." }),
);
app.use(express.static("dist"));
const errors: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof z.ZodError) {
    const issue = err.issues[0];
    return res.status(400).json({
      error: [issue?.path.join("."), issue?.message].filter(Boolean).join(": "),
    });
  }
  if (err.code === 11000 && err.keyPattern?.email)
    return res
      .status(409)
      .json({ error: "This email is already registered. Sign in instead." });
  if (err.code === 11000)
    return res.status(409).json({
      error: err.keyPattern?.endpoint
        ? "This endpoint already has a monitor."
        : "A service with that name already exists.",
    });
  if (err.status === 400 || err.status === 413)
    return res.status(err.status).json({ error: "Invalid or oversized JSON." });
  console.error(err.name);
  res.status(500).json({ error: "Unable to complete the request. Try again." });
};
app.use(errors);
