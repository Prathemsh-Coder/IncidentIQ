import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { app } from "./app.ts";
import { Service } from "./models.ts";
import { seedDemo } from "./seed.ts";

let local: MongoMemoryServer | undefined;
let uri = process.env.MONGODB_URI;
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
  await Service.init();
  if (local) await seedDemo();
} catch {
  console.error(
    "Could not initialize MongoDB. Check the connection string and database access.",
  );
  await mongoose.disconnect();
  await local?.stop({ doCleanup: false });
  process.exit(1);
}
const port = Number(process.env.PORT || 4100);
const server = app.listen(port, "127.0.0.1", () =>
  console.log("IncidentIQ ready at http://127.0.0.1:" + port),
);
async function shutdown() {
  server.close();
  await mongoose.disconnect();
  await local?.stop({ doCleanup: false });
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
