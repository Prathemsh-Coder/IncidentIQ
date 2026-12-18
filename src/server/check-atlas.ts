import mongoose from "mongoose";

// Explicit opt-in: never fall back to the local database for an Atlas check.
const uri = process.env.MONGODB_URI;
function isAtlas(value: string) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "mongodb+srv:" &&
      url.hostname.endsWith(".mongodb.net") &&
      url.pathname === "/incidentiq"
    );
  } catch {
    return false;
  }
}
if (!uri || !isAtlas(uri)) {
  console.error(
    "Set MONGODB_URI in .env to an Atlas SRV connection string with the /incidentiq database.",
  );
  process.exitCode = 1;
} else {
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
    const db = mongoose.connection.db!;
    await db.command({ ping: 1 });
    const collection = db.collection("connectionChecks");
    const _id = new mongoose.Types.ObjectId();
    await collection.insertOne({ _id, at: new Date() });
    try {
      if (!(await collection.findOne({ _id }))) throw new Error("Read failed");
    } finally {
      const cleanup = await collection.deleteOne({ _id });
      if (cleanup.deletedCount !== 1) throw new Error("Cleanup failed");
    }
    console.log("Atlas passed: ping, write, read and cleanup on incidentiq.");
  } catch (error) {
    // Never print the driver error or URI: they can contain credentials.
    const code = (error as { code?: number })?.code;
    const message = error instanceof Error ? error.message : "";
    if (code === 18 || /bad auth|authentication failed/i.test(message)) {
      console.error("Atlas rejected the database username or password.");
      process.exitCode = 2;
    } else if (
      code === 13 ||
      /not authorized|not allowed to do action/i.test(message)
    ) {
      console.error(
        "Atlas denied access. Check the readWrite role on incidentiq.",
      );
      process.exitCode = 3;
    } else {
      console.error(
        "Atlas check failed. Check cluster availability, DNS and the IP access list.",
      );
      process.exitCode = 1;
    }
  } finally {
    await mongoose.disconnect();
  }
}
