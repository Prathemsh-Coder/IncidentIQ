import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import request from "supertest";
import { app, drain } from "./app.ts";
import { once, EventEmitter } from "node:events";
import { Service, Incident } from "./models.ts";
import { serviceHealth, stages } from "../domain.ts";
import dns from "node:dns/promises";
import { publicIPv4 } from "./destination.ts";
import { approvedURLs, checkEndpoint, startMonitoring } from "./monitor.ts";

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
  const body = {
    expectedStatus: "Reported",
    status: "Investigating",
    note: "Looking into this",
  };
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
  await api
    .post(path)
    .send({ expectedStatus: "Reported", status: "Resolved", note: "Skip" })
    .expect(409);
  await api
    .post(path)
    .send({
      expectedStatus: "Reported",
      status: "Reported",
      note: "Checking alerts",
    })
    .expect(200);
  for (const [index, status] of stages.slice(1).entries())
    await api
      .post(path)
      .send({
        expectedStatus: stages[index],
        status,
        note: "Update: " + status,
      })
      .expect(200);
  await api
    .post(path)
    .send({ expectedStatus: "Resolved", status: "Resolved", note: "Again" })
    .expect(409);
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

test("competing transitions have one winner; stale retries are not notes", async () => {
  const other = request.agent(app);
  await other.post("/api/auth/login").send(credentials).expect(200);
  for (const clients of [
    [api, other],
    [other, api],
  ]) {
    const { body } = await api
      .post("/api/incidents")
      .send({ ...report, services: [service] })
      .expect(201);
    const path = "/api/incidents/" + body._id + "/updates";
    const change = { expectedStatus: "Reported", status: "Investigating" };
    const results = await Promise.all(
      clients.map((client, index) =>
        client.post(path).send({ ...change, note: "Update " + index }),
      ),
    );
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    // Deterministic case: the next request starts after the first has committed.
    await other
      .post(path)
      .send({ ...change, note: "Late retry" })
      .expect(409);
    await other
      .post(path)
      .send({ status: "Investigating", note: "No original status" })
      .expect(400);
    const saved = await Incident.findById(body._id).orFail();
    assert.equal(saved.status, "Investigating");
    assert.deepEqual(
      saved.timeline.map((e) => e.status),
      ["Reported", "Investigating"],
    );
    assert.equal(
      saved.timeline[1]?.note,
      "Update " + results.findIndex((r) => r.status === 200),
    );
    await other
      .post(path)
      .send({
        expectedStatus: "Investigating",
        status: "Investigating",
        note: "Intentional note",
      })
      .expect(200);
    assert.equal(
      (await Incident.findById(body._id).orFail()).timeline.length,
      3,
    );
  }
});

test("endpoint setup rejects unsafe URLs and malformed operator settings", async () => {
  for (const url of [
    "http://localhost",
    "https://127.0.0.1/",
    "https://user:pass@example.com/",
    "https://example.com/?secret=key",
    "https://example.com/health#secret",
    "https://example.com:8443/status",
    "https://[::1]/",
    "https://localhost/",
    "https://printer.lan/health",
    "https://router.home/",
    "https://example.onion/",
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
  await request(app)
    .post("/api/monitor/preview")
    .send({ endpoint: "demo" })
    .expect(401);
  for (const endpoint of [
    "demo",
    "https://example.invalid/test",
    "http://127.0.0.1/",
  ]) {
    await api.post("/api/monitor/preview").send({ endpoint }).expect(400);
  }
});

test("user endpoints are scoped, canonicalized and revalidated on every check", async (t) => {
  for (const address of [
    "127.0.0.1",
    "10.0.0.1",
    "169.254.169.254",
    "168.63.129.16",
    "192.168.0.1",
    "100.64.0.1",
    "::1",
  ])
    assert.equal(publicIPv4(address), false);
  const client = request.agent(app);
  await client
    .post("/api/auth/register")
    .send({ ...credentials, email: "monitor@example.test" })
    .expect(200);
  // Isolate DNS from the network. No valid external request is sent in this test.
  const records = [{ address: "1.1.1.1", family: 4 }];
  t.mock.method(dns, "lookup", async () => records);
  const endpoint = "https://health.example.com/status";
  const { body } = await client
    .post("/api/services")
    .send({ name: "Health", endpoint: "https://Health.example.com:443/status" })
    .expect(201);
  t.after(async () => {
    await Service.deleteOne({ _id: body._id });
  });
  assert.equal(body.endpoint, endpoint);
  assert.equal(body.checks, undefined);
  assert.equal(
    (await client.get("/api/services?health=1").expect(200)).body[0].paused,
    false,
  );
  assert.ok(
    (await client.get("/api/monitor").expect(200)).body.targets.includes(
      endpoint,
    ),
  );
  assert.ok(
    !(await api.get("/api/monitor").expect(200)).body.targets.includes(
      endpoint,
    ),
  );
  await client
    .post("/api/services")
    .send({ name: "Duplicate", endpoint })
    .expect(409);
  await client
    .post("/api/services")
    .send({ name: "Invalid", registeredEndpoint: true })
    .expect(400);
  records.push({ address: "127.0.0.1", family: 4 });
  await client.post("/api/monitor/preview").send({ endpoint }).expect(400);
  await client
    .post("/api/services")
    .send({ name: "Private", endpoint: endpoint + "/other" })
    .expect(400);
  const check = await checkEndpoint(body._id, 0);
  assert.equal(check?.code, 0);
  assert.equal(check?.ok, false);
  assert.equal((await Service.findById(body._id).orFail()).checks?.length, 1);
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
  const services = (await api.get("/api/services")).body;
  assert.ok(services.every((s: { checks?: unknown }) => !s.checks));
  const detailed = (await api.get("/api/services?checks=1")).body;
  const health = (await api.get("/api/services?health=1").expect(200)).body;
  const demo = health.find((s: { _id: string }) => s._id === monitored._id);
  assert.equal(demo.checks.length, 1);
  assert.equal(demo.checks[0].code, 200);
  assert.equal(demo.health, "Degraded");
  assert.equal(
    detailed.find((s: { _id: string }) => s._id === monitored._id).checks
      .length,
    60,
  );
});

test("note limit preserves earlier entries and still allows resolution", async () => {
  const incident = (
    await api
      .post("/api/incidents")
      .send({ ...report, services: [service] })
      .expect(201)
  ).body;
  const path = "/api/incidents/" + incident._id;
  const note = "a".repeat(1000);
  await Incident.updateOne(
    { _id: incident._id },
    {
      $push: {
        timeline: {
          $each: Array.from({ length: 498 }, () => ({
            status: "Reported",
            note,
            at: new Date(),
          })),
        },
      },
    },
  );
  await api
    .post(path + "/updates")
    .send({ note, expectedStatus: "Reported", status: "Reported" })
    .expect(200);
  await api
    .post(path + "/updates")
    .send({ note, expectedStatus: "Reported", status: "Reported" })
    .expect(409);
  for (const [index, status] of stages.slice(1).entries())
    await api
      .post(path + "/updates")
      .send({ note, expectedStatus: stages[index], status })
      .expect(200);
  const detail = (await api.get(path).expect(200)).body;
  assert.equal(detail.timeline.length, 504);
  assert.equal(detail.timeline[0].note, report.note);
  assert.equal(detail.status, "Resolved");
  assert.equal((await api.get("/api/activity").expect(200)).body.length, 5);
});

test("automatic recovery preserves the first report and all 500 existing events", async () => {
  const client = request.agent(app);
  await client
    .post("/api/auth/register")
    .send({ ...credentials, email: "full-monitor@example.test" })
    .expect(200);
  const { body: monitored } = await client
    .post("/api/services")
    .send({ name: "Timeline monitor", endpoint: "demo" })
    .expect(201);
  const check = (down: boolean) =>
    client.post("/api/monitor/demo").send({ down }).expect(200);
  for (let n = 0; n < 3; n++) await check(true);
  const incident = await Incident.findOne({
    activeMonitor: monitored._id,
  }).orFail();
  const notes = Array.from({ length: 499 }, (_, i) => ({
    status: "Reported",
    note: "Existing " + i,
    at: new Date(),
  }));
  await Incident.updateOne(
    { _id: incident._id },
    { $push: { timeline: { $each: notes } } },
  );
  await client
    .post("/api/incidents/" + incident._id + "/updates")
    .send({
      expectedStatus: "Reported",
      status: "Reported",
      note: "Extra note",
    })
    .expect(409);
  await check(false);
  assert.equal(
    (await Incident.findById(incident._id).orFail()).status,
    "Reported",
  );
  await check(false);
  await check(false);
  const recovered = await Incident.findById(incident._id).orFail();
  assert.equal(recovered.status, "Resolved");
  assert.equal(recovered.activeMonitor, undefined);
  assert.equal(recovered.timeline.length, 501);
  assert.deepEqual(
    recovered.timeline.map((e) => e.note),
    [
      incident.timeline[0]!.note,
      ...notes.map((n) => n.note),
      "Recovered after two successful checks.",
    ],
  );
  const last = recovered.timeline.at(-1)!;
  assert.equal(last.status, "Resolved");
  assert.ok(recovered.resolvedAt);
  assert.equal(recovered.resolvedAt.getTime(), last.at.getTime());
});

test("cursor pages return all 10,000 summaries exactly once even with identical timestamps", async () => {
  const client = request.agent(app);
  await client
    .post("/api/auth/register")
    .send({ ...credentials, email: "pages@example.test" })
    .expect(200);
  const s = (await client.post("/api/services").send({ name: "Test" })).body;
  const createdAt = new Date();
  const accountId = new mongoose.Types.ObjectId(s.accountId);
  const records = Array.from({ length: 10000 }, (_, i) => ({
    _id: new mongoose.Types.ObjectId(),
    accountId,
    createdAt,
    services: [new mongoose.Types.ObjectId(s._id)],
    title: "Incident " + i,
    severity: "P2",
    owner: "Alex",
    status: "Reported",
    timeline: [{ status: "Reported", note: "detail only", at: createdAt }],
  }));
  await Incident.collection.insertMany(records);
  const day = 86400000;
  const boundaries = Array.from(
    { length: 8 },
    (_, i) => createdAt.getTime() + (i - 6) * day,
  );
  const totals = (
    await client.get("/api/overview?days=" + boundaries.join(",")).expect(200)
  ).body;
  assert.equal(totals.active, 10000);
  assert.equal(totals.healthy, 0);
  assert.equal(totals.total, 1);
  assert.equal(totals.days[6].count, 10000);
  assert.equal(totals.mttr, null);
  await client.get("/api/overview?days=1,1").expect(400);
  await client.get("/api/incidents?limit=101").expect(400);
  await client.get("/api/incidents?severity=P0").expect(200, []);
  await client.get("/api/incidents?q=.%2A").expect(200, []);
  const filtered = (
    await client
      .get("/api/incidents?q=test&status=Active&severity=P2&limit=5")
      .expect(200)
  ).body;
  assert.equal(filtered.length, 5);
  assert.deepEqual(filtered[0].serviceNames, ["Test"]);
  const health = (await client.get("/api/services?health=1").expect(200)).body;
  assert.equal(health[0].active, 10000);
  assert.equal(health[0].health, "Degraded");
  const remaining = new Set(records.map((row) => String(row._id)));
  let cursor = "";
  do {
    const page = await client
      .get("/api/incidents" + (cursor ? "?after=" + cursor : ""))
      .expect(200);
    assert.equal(page.body.length, 100);
    for (const item of page.body) {
      assert.equal(item.timeline, undefined);
      assert.ok(remaining.delete(item._id));
    }
    cursor = page.headers["x-next-cursor"] ?? "";
  } while (cursor);
  assert.equal(remaining.size, 0);
  await client.get("/api/incidents?after=bad").expect(400);
});

test(
  "shutdown rejects new work and waits for both an HTTP write and a running probe",
  { timeout: 10000 },
  async (t) => {
    // Keep the disposable scheduler fixture independent of earlier monitors.
    await Service.updateMany({ endpoint: "demo" }, { $unset: { endpoint: 1 } });
    const client = request.agent(app);
    await client
      .post("/api/auth/register")
      .send({ ...credentials, email: "drain@example.test" })
      .expect(200);
    const record = (
      await client
        .post("/api/services")
        .send({ name: "Drain test", endpoint: "demo" })
    ).body;
    const gates = new EventEmitter();
    const started = Promise.all([once(gates, "probe"), once(gates, "request")]);
    const original = globalThis.fetch;
    t.mock.method(
      globalThis,
      "fetch",
      async (...args: Parameters<typeof fetch>) => {
        gates.emit("probe");
        await once(gates, "releaseProbe");
        return original(...args);
      },
    );
    app.post("/test-delayed", async (_req, res) => {
      gates.emit("request");
      await once(gates, "releaseRequest");
      await Service.updateOne({ _id: record._id }, { name: "Drained" });
      res.sendStatus(200);
    });
    const server = app.listen(0, "127.0.0.1");
    t.after(() => {
      server.close();
    });
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing server address");
    const pending = request(server)
      .post("/test-delayed")
      .then((r) => r.status);
    const stop = startMonitoring(address.port);
    await started;
    const closing = drain.close(server, stop);
    await request(server).get("/healthz").expect(503);
    gates.emit("releaseRequest");
    assert.equal(await pending, 200);
    assert.ok(server.listening);
    gates.emit("releaseProbe");
    await closing;
    assert.equal(server.listening, false);
    assert.equal((await Service.findById(record._id).orFail()).name, "Drained");
    assert.ok(
      await Service.exists({
        _id: record._id,
        "checks.0": { $exists: true },
        "checks.code": 200,
      }),
    );
  },
);
