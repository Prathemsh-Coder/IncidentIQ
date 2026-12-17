import type { RequestHandler } from "express";
import type { Server } from "node:http";

// Keep the loopback demo target available until outstanding requests and
// scheduled probes finish. Reject new public work as soon as draining starts.
export function createDrain() {
  const pending = new Set<Promise<void>>();
  let stopping = false;
  const middleware: RequestHandler = (_req, res, next) => {
    if (stopping) {
      res
        .set("Connection", "close")
        .status(503)
        .json({ error: "Server is restarting. Retry shortly." });
      return;
    }
    const finished = new Promise<void>((resolve) => res.once("close", resolve));
    pending.add(finished);
    void finished.then(() => pending.delete(finished));
    next();
  };
  async function close(server: Server, stopMonitoring?: () => Promise<void>) {
    stopping = true;
    await Promise.all([stopMonitoring?.(), ...pending]);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  return {
    middleware,
    close,
    get stopping() {
      return stopping;
    },
  };
}
