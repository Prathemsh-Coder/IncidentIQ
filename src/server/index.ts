import { resolve } from "node:path";
import { connectDatabase } from "./database.ts";
import { app, drain } from "./app.ts";
import { Service, Incident } from "./models.ts";
import { startMonitoring } from "./monitor.ts";
import { initAuth } from "./auth.ts";
const production = process.env.NODE_ENV === "production";

const uri = process.env.MONGODB_URI;
if (!uri && production)
  throw new Error("MONGODB_URI is required in production.");
let disconnect: (() => Promise<void>) | undefined;
try {
  disconnect = await connectDatabase(uri, resolve(".data"));
  await Promise.all([Service.init(), Incident.init(), initAuth()]);
} catch {
  console.error(
    "Could not initialize MongoDB. Check the connection string and database access.",
  );
  await disconnect?.();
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
  await disconnect?.();
  clearTimeout(deadline);
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
