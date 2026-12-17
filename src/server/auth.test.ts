import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import request from "supertest";
import { app } from "./app.ts";
import { initAuth } from "./auth.ts";
import { Service, Incident } from "./models.ts";
let db: MongoMemoryServer;
before(async () => {
  db = await MongoMemoryServer.create();
  await mongoose.connect(db.getUri("accounts"));
  await Promise.all([initAuth(), Service.init(), Incident.init()]);
});
after(async () => {
  await mongoose.disconnect();
  await db?.stop();
});

const password = "temporary-test-password";
test("protected routes require a session; invalid credentials fail; logout revokes a captured cookie", async () => {
  const client = request.agent(app);
  const creds = { email: "Alex@example.test", password };
  for (const path of ["services", "incidents", "monitor", "auth/me"])
    await client.get("/api/" + path).expect(401);
  await client
    .post("/api/auth/register")
    .send({ ...creds, password: "short" })
    .expect(400);
  const registered = await client
    .post("/api/auth/register")
    .send(creds)
    .expect(200);
  assert.deepEqual(registered.body, { email: "alex@example.test" });
  const cookie = registered.headers["set-cookie"]![0]!;
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  await client
    .post("/api/auth/register")
    .send({ ...creds, email: "alex@example.test" })
    .expect(409);
  await client.post("/api/auth/logout").send({}).expect(200);
  await request(app)
    .get("/api/services")
    .set("Cookie", cookie.split(";")[0]!)
    .expect(401);
  await client
    .post("/api/auth/login")
    .send({ ...creds, password: "incorrect-value" })
    .expect(401);
  await client.post("/api/auth/login").send(creds).expect(200);
  await client.get("/api/auth/me").expect(200, { email: "alex@example.test" });
  await mongoose.connection
    .collection("sessions")
    .updateMany(
      { email: "alex@example.test" },
      { $set: { expires: new Date(0) } },
    );
  await client.get("/api/services").expect(401);
});
test("logout revokes only the calling session, including replays of its old cookie", async () => {
  const first = request.agent(app);
  const second = request.agent(app);
  const email = "sessions@example.test";
  const registered = await first
    .post("/api/auth/register")
    .send({ email, password })
    .expect(200);
  const cookie = registered.headers["set-cookie"]![0]!.split(";")[0]!;
  await second.post("/api/auth/login").send({ email, password }).expect(200);
  const sessions = mongoose.connection.collection("sessions");
  const active = () =>
    sessions.countDocuments({ email, expires: { $gt: new Date() } });
  assert.equal(await active(), 2);
  await first.post("/api/auth/logout").send({}).expect(200);
  assert.equal(await active(), 1);
  await first.get("/api/incidents").expect(401);
  await request(app).get("/api/incidents").set("Cookie", cookie).expect(401);
  await second.get("/api/incidents").expect(200, []);
  await second.get("/api/auth/me").expect(200, { email });
});

test("two users can use the same service name and demo without seeing or updating each other’s data", async () => {
  const a = request.agent(app),
    b = request.agent(app);
  for (const [client, email] of [
    [a, "a@example.test"],
    [b, "b@example.test"],
  ] as const)
    await client
      .post("/api/auth/register")
      .send({ email, password })
      .expect(200);
  const service = { name: "Billing", endpoint: "demo" };
  const id = (await a.post("/api/services").send(service).expect(201)).body._id;
  const report = {
    title: "Billing failed",
    owner: "Alex",
    note: "Cards declined",
    severity: "P1",
    services: [id],
  };
  const incident = (await a.post("/api/incidents").send(report).expect(201))
    .body;
  await b.get("/api/services").expect(200, []);
  await b.get("/api/incidents").expect(200, []);
  await b.get("/api/incidents/" + incident._id).expect(404);
  await b.get("/api/activity").expect(200, []);
  await b.post("/api/services").send(service).expect(201);
  await b.post("/api/incidents").send(report).expect(422);
  await b
    .post("/api/incidents/" + incident._id + "/updates")
    .send({
      note: "Testing",
      expectedStatus: "Reported",
      status: "Investigating",
    })
    .expect(404);
  await b
    .post("/api/services")
    .send({ name: "test", accountId: incident.accountId })
    .expect(400);
  for (let i = 0; i < 3; i++)
    await a.post("/api/monitor/demo").send({ down: true }).expect(200);
  assert.equal((await a.get("/api/incidents")).body.length, 2);
  assert.equal((await b.get("/api/monitor")).body.demoDown, false);
  await b.get("/api/incidents").expect(200, []);
  const check = await b
    .post("/api/monitor/demo")
    .send({ down: false })
    .expect(200);
  assert.equal(check.body.code, 200);
  assert.equal((await a.get("/api/monitor")).body.demoDown, true);
});
test("samples are opt-in and scoped to the new account", async () => {
  const client = request.agent(app);
  await client
    .post("/api/auth/register")
    .send({ email: "samples@example.test", password, samples: true })
    .expect(200);
  assert.equal((await client.get("/api/services")).body.length, 6);
  assert.equal((await client.get("/api/incidents")).body.length, 10);
});

for (const step of ["services", "incidents", "session"]) {
  test(
    "login resumes interrupted registration at " +
      step +
      " without duplicating samples",
    async (t) => {
      const client = request.agent(app);
      const email = step + "@example.test";
      const fail = async () => {
        throw new Error("Simulated setup failure");
      };
      const mock =
        step === "session"
          ? t.mock.method(mongoose.model("Session"), "create", fail)
          : t.mock.method(
              step === "services" ? Service : Incident,
              "bulkWrite",
              fail,
            );
      await client
        .post("/api/auth/register")
        .send({ email, password, samples: true })
        .expect(503);
      await client.get("/api/auth/me").expect(401);
      mock.mock.restore();
      await client
        .post("/api/auth/login")
        .send({ email, password })
        .expect(200);
      assert.equal((await client.get("/api/services")).body.length, 6);
      assert.equal((await client.get("/api/incidents")).body.length, 10);
    },
  );
}
