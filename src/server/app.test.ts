import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import request from "supertest";
import { app } from "./app.ts";
import { Service, Incident } from "./models.ts";
import { serviceHealth, stages } from "../domain.ts";

let db: MongoMemoryServer;
let service: string;
const api = request(app);
const report = {
  title: "Latency spike",
  severity: "P1",
  owner: "Ali",
  note: "Investigate",
};
before(async () => {
  db = await MongoMemoryServer.create();
  await mongoose.connect(db.getUri("test"));
  await Service.init();
  service = (
    await api.post("/api/services").send({ name: "Checkout" }).expect(201)
  ).body._id;
});
after(async () => {
  await mongoose.disconnect();
  await db?.stop();
});

test("rejects duplicate service names regardless of case or whitespace", async () => {
  await api.post("/api/services").send({ name: " checkout " }).expect(409);
  assert.equal((await api.get("/api/services").expect(200)).body.length, 1);
});
test("invalid reports and missing references do not write documents", async () => {
  for (const fields of [
    { title: "  " },
    { severity: "P9" },
    { services: [] },
    { services: [service, service] },
    { status: "Resolved" },
  ]) {
    await api
      .post("/api/incidents")
      .send({ ...report, services: [service], ...fields })
      .expect(400);
  }
  await api
    .post("/api/incidents")
    .send({ ...report, services: [new mongoose.Types.ObjectId()] })
    .expect(422);
  assert.equal(await Incident.countDocuments(), 0);
});
test("distinguishes malformed IDs and missing incidents", async () => {
  const body = { status: "Investigating", note: "Looking into this" };
  await api.post("/api/incidents/invalid/updates").send(body).expect(400);
  await api
    .post("/api/incidents/" + service + "/updates")
    .send(body)
    .expect(404);
});
test("status, notes and resolution persist; other open incidents still affect health", async () => {
  const open = await api
    .post("/api/incidents")
    .send({ ...report, services: [service] })
    .expect(201);
  const critical = await api
    .post("/api/incidents")
    .send({ ...report, services: [service], severity: "P0" })
    .expect(201);
  assert.equal(serviceHealth(service, [open.body, critical.body]), "Outage");
  const path = "/api/incidents/" + critical.body._id + "/updates";
  await api.post(path).send({ status: "Resolved", note: "Skip" }).expect(409);
  await api
    .post(path)
    .send({ status: "Reported", note: "Checking alerts" })
    .expect(200);
  for (const status of stages.slice(1))
    await api
      .post(path)
      .send({ status, note: "Update: " + status })
      .expect(200);
  await api.post(path).send({ status: "Resolved", note: "Again" }).expect(409);
  const saved = await Incident.findById(critical.body._id).orFail();
  assert.equal(saved.timeline.length, 6);
  assert.equal(
    saved.resolvedAt?.getTime(),
    saved.timeline.at(-1)?.at.getTime(),
  );
  const incidents = (await api.get("/api/incidents").expect(200)).body;
  assert.equal(serviceHealth(service, incidents), "Degraded");
  assert.equal(serviceHealth(service, []), "Operational");
});
