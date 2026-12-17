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
      await collection.deleteOne({ _id });
    }
    console.log("Atlas passed: ping, write, read and cleanup on incidentiq.");
  } catch {
    console.error(
      "Atlas check failed. Verify database user permissions, password encoding, DNS and the network access list.",
    );
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
