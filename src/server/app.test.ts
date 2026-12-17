import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import request from "supertest";
import { app } from "./app.ts";
import { Service, Incident } from "./models.ts";
import { serviceHealth, stages } from "../domain.ts";
import { approvedURLs } from "./monitor.ts";

let db: MongoMemoryServer;
let service: string;
const api = request.agent(app);
const credentials = {
  email: "first@example.test",
  password: "testing-only-123",
};
const report = {
  title: "Latency spike",
  severity: "P1",
  owner: "Ali",
  note: "Investigate",
};
before(async () => {
  db = await MongoMemoryServer.create();
  await mongoose.connect(db.getUri("test"));
  await Promise.all([Service.init(), Incident.init()]);
  await api.post("/api/auth/register").send(credentials).expect(200);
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

test("endpoint setup rejects unapproved URLs and malformed operator settings", async () => {
  for (const url of [
    "http://localhost",
    "https://127.0.0.1/",
    "https://user:pass@example.com/",
    "https://example.com/?secret=key",
  ]) {
    assert.throws(() => approvedURLs(url));
  }
  assert.deepEqual(approvedURLs("https://example.com/health"), [
    "https://example.com/health",
  ]);
  await api
    .post("/api/services")
    .send({ name: "Other", endpoint: "http://localhost:1234" })
    .expect(400);
  await api.post("/api/monitor/demo").send({ down: true }).expect(404);
});

test("real HTTP checks debounce outages, recover independently and bound history", async () => {
  const monitored = (
    await api
      .post("/api/services")
      .send({ name: "Billing", endpoint: "demo" })
      .expect(201)
  ).body;
  await api
    .post("/api/services")
    .send({ name: "Duplicate", endpoint: "demo" })
    .expect(409);
  const manual = (
    await api
      .post("/api/incidents")
      .send({ ...report, services: [monitored._id] })
      .expect(201)
  ).body;
  async function check(down: boolean) {
    const response = await api
      .post("/api/monitor/demo")
      .send({ down })
      .expect(200);
    assert.equal(response.body.code, down ? 503 : 200);
    assert.equal(response.body.ok, !down);
  }
  const monitorQuery = { activeMonitor: monitored._id };
  for (const down of [true, true, false, true, true]) await check(down);
  assert.equal(await Incident.countDocuments(monitorQuery), 0);
  await check(true);
  const first = await Incident.findOne(monitorQuery).orFail();
  assert.equal(first.severity, "P0");
  await check(true);
  await check(false);
  assert.equal(await Incident.countDocuments(monitorQuery), 1);
  await check(false);
  const recovered = await Incident.findById(first._id).orFail();
  assert.equal(recovered.status, "Resolved");
  assert.equal(recovered.timeline.length, 2);
  assert.equal(
    (await Incident.findById(manual._id).orFail()).status,
    "Reported",
  );
  for (let i = 0; i < 3; i++) await check(true);
  assert.notEqual(
    String((await Incident.findOne(monitorQuery).orFail())._id),
    String(first._id),
  );
  for (let i = 0; i < 51; i++) await check(false);
  assert.equal(
    (await Service.findById(monitored._id).orFail()).checks?.length,
    60,
  );
  assert.equal(await Incident.countDocuments({ services: monitored._id }), 3);
});
