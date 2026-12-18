import { mkdir } from "node:fs/promises";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";

export async function connectDatabase(uri: string | undefined, dbPath: string) {
  let local: MongoMemoryServer | undefined;
  if (!uri) {
    await mkdir(dbPath, { recursive: true });
    local = await MongoMemoryServer.create({
      instance: { dbPath, storageEngine: "wiredTiger" },
    });
    uri = local.getUri("incidentiq");
  }

  async function disconnect() {
    await mongoose.disconnect();
    await local?.stop({ doCleanup: false });
  }

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 8000,
      // The bundled server can stop immediately after a successful API response.
      // Wait for its journal before acknowledging writes. Keep external settings.
      ...(local ? { journal: true } : {}),
    });
    return disconnect;
  } catch (error) {
    await disconnect();
    throw error;
  }
}
