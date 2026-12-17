import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { app, drain } from "./app.ts";
import { Service, Incident } from "./models.ts";
import { startMonitoring } from "./monitor.ts";
import { initAuth } from "./auth.ts";
const production = process.env.NODE_ENV === "production";

let local: MongoMemoryServer | undefined;
let uri = process.env.MONGODB_URI;
if (!uri && production)
  throw new Error("MONGODB_URI is required in production.");
if (!uri) {
  const dbPath = resolve(".data");
  await mkdir(dbPath, { recursive: true });
  local = await MongoMemoryServer.create({
    instance: { dbPath, storageEngine: "wiredTiger" },
  });
  uri = local.getUri("incidentiq");
}
try {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  await Promise.all([Service.init(), Incident.init(), initAuth()]);
} catch {
  console.error(
    "Could not initialize MongoDB. Check the connection string and database access.",
  );
  await mongoose.disconnect();
  await local?.stop({ doCleanup: false });
  process.exit(1);
}
const port = Number(process.env.PORT || 4100);
let stopMonitoring: ReturnType<typeof startMonitoring> | undefined;
const server = app.listen(port, production ? "0.0.0.0" : "127.0.0.1", () => {
  console.log("IncidentIQ ready at http://127.0.0.1:" + port);
  if (process.env.MONITOR_ENABLED !== "false" && !drain.stopping)
    stopMonitoring = startMonitoring(port);
});
async function shutdown() {
  if (drain.stopping) return;
  const deadline = setTimeout(() => {
    console.error("Shutdown exceeded 20 seconds; forcing exit.");
    process.exit(1);
  }, 20000);
  deadline.unref();
  await drain.close(server, stopMonitoring);
  await mongoose.disconnect();
  await local?.stop({ doCleanup: false });
  clearTimeout(deadline);
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
