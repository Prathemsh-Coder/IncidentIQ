import mongoose, { Schema } from "mongoose";
import { priorities, stages } from "../domain.ts";

const serviceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
  },
  { versionKey: false },
);
serviceSchema.index(
  { name: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } },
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
    title: { type: String, required: true, maxlength: 120 },
    owner: { type: String, required: true, maxlength: 60 },
    services: [{ type: Schema.Types.ObjectId, ref: "Service", required: true }],
    severity: { type: String, enum: priorities, required: true },
    status: { type: String, enum: stages, required: true },
    createdAt: { type: Date, required: true },
    resolvedAt: Date,
    timeline: [eventSchema],
  },
  { versionKey: false },
);
incidentSchema.index({ createdAt: -1 });
export const Service = mongoose.model("Service", serviceSchema);
export const Incident = mongoose.model("Incident", incidentSchema);
