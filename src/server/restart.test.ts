import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import mongoose from "mongoose";
import request from "supertest";
import { app } from "./app.ts";
import { connectDatabase } from "./database.ts";

test("local MongoDB preserves a recovery acknowledged just before shutdown", async (t) => {
  const path = await mkdtemp(join(tmpdir(), "incidentiq-restart-"));
  let disconnect = await connectDatabase(undefined, path);
  t.after(async () => {
    await disconnect();
    await rm(path, { recursive: true, force: true, maxRetries: 3 });
  });
  // Timing alone cannot reproduce a lost write reliably on every platform.
  assert.equal(mongoose.connection.db?.writeConcern?.journal, true);
  const credentials = {
    email: "restart@example.test",
    password: "test-only-123",
  };
  const api = request.agent(app);
  await api.post("/api/auth/register").send(credentials).expect(200);
  await api
    .post("/api/services")
    .send({ name: "Demo", endpoint: "demo" })
    .expect(201);
  const check = (down: boolean) =>
    api.post("/api/monitor/demo").send({ down }).expect(200);
  for (let i = 0; i < 3; i++) await check(true);
  const [outage] = (await api.get("/api/incidents").expect(200)).body;
  assert.equal(outage.status, "Reported");
  await check(false);
  await check(false);
  await disconnect();

  disconnect = await connectDatabase(undefined, path);
  const reopened = request.agent(app);
  await reopened.post("/api/auth/login").send(credentials).expect(200);
  const { body } = await reopened
    .get("/api/incidents/" + outage._id)
    .expect(200);
  assert.equal(body.status, "Resolved");
  assert.equal(body.timeline.length, 2);
  assert.equal(body.timeline[1].status, "Resolved");
  assert.equal(body.timeline[1].at, body.resolvedAt);
  assert.equal(body.activeMonitor, undefined);
});
