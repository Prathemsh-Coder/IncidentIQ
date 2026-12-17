import express, { type ErrorRequestHandler } from "express";
import { z } from "zod";
import { nextStage, priorities, stages } from "../domain.ts";
import { Incident, Service } from "./models.ts";
import { monitor, targets } from "./monitor.ts";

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
const update = z.strictObject({ status: z.enum(stages), note });

export const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "24kb" }));
app.use("/api/monitor", monitor);
app.get("/api/services", async (_req, res) => {
  res.json(await Service.find().sort({ name: 1 }).lean());
});
app.post("/api/services", async (req, res) => {
  const data = z
    .strictObject({
      name: z.string().trim().min(2).max(60),
      endpoint: z.enum(targets).optional(),
    })
    .parse(req.body);
  res.status(201).json(await Service.create(data));
});
app.get("/api/incidents", async (_req, res) => {
  res.json(await Incident.find().sort({ createdAt: -1 }).lean());
});
app.post("/api/incidents", async (req, res) => {
  const { note, ...fields } = report.parse(req.body);
  const count = await Service.countDocuments({ _id: { $in: fields.services } });
  if (count !== fields.services.length)
    return res.status(422).json({ error: "Select existing services only." });
  const now = new Date();
  const status = stages[0];
  res.status(201).json(
    await Incident.create({
      ...fields,
      status,
      createdAt: now,
      timeline: [{ note, at: now, status }],
    }),
  );
});
app.post("/api/incidents/:id/updates", async (req, res) => {
  const _id = id.parse(req.params.id);
  const { status, note } = update.parse(req.body);
  const current = await Incident.findById(_id)
    .select("status activeMonitor")
    .lean();
  if (!current) return res.status(404).json({ error: "Incident not found." });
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
    { _id, status: current.status },
    {
      $set: status === "Resolved" ? { status, resolvedAt: at } : { status },
      $push: { timeline: { note, at, status } },
    },
    { returnDocument: "after", runValidators: true },
  );
  if (!saved)
    return res
      .status(409)
      .json({ error: "Status changed. Refresh and retry." });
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
  if (err.code === 11000)
    return res
      .status(409)
      .json({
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
