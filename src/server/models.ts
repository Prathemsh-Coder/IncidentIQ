import mongoose, { Schema } from "mongoose";
import { priorities, stages } from "../domain.ts";

const serviceSchema = new Schema(
  {
    accountId: { type: Schema.Types.ObjectId, required: true },
    demoDown: Boolean,
    name: { type: String, required: true, trim: true, maxlength: 60 },
    endpoint: String,
    registeredEndpoint: Boolean,
    checks: {
      type: [
        new Schema(
          { at: Date, code: Number, ms: Number, ok: Boolean },
          { _id: false },
        ),
      ],
      default: undefined,
    },
  },
  { versionKey: false },
);
serviceSchema.index(
  { accountId: 1, name: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } },
);
serviceSchema.index({ accountId: 1, _id: -1 });
serviceSchema.index(
  { accountId: 1, endpoint: 1 },
  { unique: true, partialFilterExpression: { endpoint: { $type: "string" } } },
);

const eventSchema = new Schema(
  {
    at: { type: Date, required: true },
    status: { type: String, enum: stages, required: true },
    note: { type: String, required: true, maxlength: 1000 },
  },
  { _id: false },
);

const incidentSchema = new Schema(
  {
    accountId: { type: Schema.Types.ObjectId, required: true },
    title: { type: String, required: true, maxlength: 120 },
    owner: { type: String, required: true, maxlength: 60 },
    services: [{ type: Schema.Types.ObjectId, ref: "Service", required: true }],
    severity: { type: String, enum: priorities, required: true },
    status: { type: String, enum: stages, required: true },
    createdAt: { type: Date, required: true },
    resolvedAt: Date,
    activeMonitor: Schema.Types.ObjectId,
    timeline: [eventSchema],
  },
  { versionKey: false },
);
incidentSchema.index({ accountId: 1, createdAt: -1, _id: -1 });
// Only automated incidents carry this key. Recovery releases it for the next outage.
incidentSchema.index({ activeMonitor: 1 }, { unique: true, sparse: true });
export const Service = mongoose.model(
  "Service",
  serviceSchema,
  "workspaceServices",
);
export const Incident = mongoose.model(
  "Incident",
  incidentSchema,
  "workspaceIncidents",
);
