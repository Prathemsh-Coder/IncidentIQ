import { lookup } from "node:dns/promises";
import { get } from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { randomBytes } from "node:crypto";
import { Router, type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { Incident, Service } from "./models.ts";

export function approvedURLs(raw: string) {
  return [
    ...new Set(
      raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((value) => {
          const url = new URL(value);
          if (
            url.protocol !== "https:" ||
            url.username ||
            url.password ||
            url.search ||
            url.hash ||
            url.port ||
            isIP(url.hostname) ||
            url.hostname.includes(":")
          )
            throw new Error(
              "MONITOR_URLS requires public HTTPS hostnames without credentials, query, fragment or custom port.",
            );
          return url.href;
        }),
    ),
  ];
}
const approved = approvedURLs(process.env.MONITOR_URLS ?? "");
export const targets = ["demo", ...approved];
const localKey = randomBytes(32).toString("hex");
export const demoHealth: RequestHandler = (req, res) => {
  if (req.get("x-demo-key") !== localKey) return res.sendStatus(404);
  res.sendStatus(req.get("x-demo-down") === "true" ? 503 : 200);
};

// Pin the validated address for this request. Keep the original hostname for TLS.
async function publicStatus(endpoint: string, signal: AbortSignal) {
  if (!approved.includes(endpoint)) throw new Error("Unapproved endpoint");
  const url = new URL(endpoint);
  const { address } = await lookup(url.hostname, { family: 4 });
  if (ipaddr.parse(address).range() !== "unicast")
    throw new Error("Non-public address");
  signal.throwIfAborted();
  return new Promise<number>((resolve, reject) => {
    const request = get(
      url,
      {
        signal,
        agent: false,
        family: 4,
        lookup: (_host, _options, done) => done(null, address, 4),
      },
      (response) => {
        resolve(response.statusCode ?? 0);
        response.destroy();
      },
    );
    request.on("error", reject);
  });
}

async function probe(endpoint: string, port: number, down: boolean) {
  const start = performance.now();
  const signal = AbortSignal.timeout(5000);
  let code = 0;
  try {
    if (endpoint === "demo") {
      const response = await fetch(
        "http://127.0.0.1:" + port + "/api/monitor/demo/health",
        {
          signal,
          redirect: "manual",
          headers: { "x-demo-key": localKey, "x-demo-down": String(down) },
        },
      );
      code = response.status;
      await response.body?.cancel();
    } else {
      code = await Promise.race([
        publicStatus(endpoint, signal),
        new Promise<never>((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          }),
        ),
      ]);
    }
  } catch {
    /* Code 0 denotes no HTTP response, including timeout or DNS failure. */
  }
  return {
    at: new Date(),
    ok: code >= 200 && code < 300,
    code,
    ms: Math.round(performance.now() - start),
  };
}

const running = new Set<string>();
export async function checkEndpoint(id: string, port: number, down?: boolean) {
  if (running.has(id)) return;
  running.add(id);
  try {
    const service = await Service.findById(id).select(
      "name accountId endpoint demoDown",
    );
    if (!service?.endpoint || !targets.includes(service.endpoint)) return;
    const { endpoint, accountId } = service;
    const check = await probe(
      endpoint,
      port,
      down ?? service.demoDown ?? false,
    );
    const saved = await Service.findOneAndUpdate(
      { _id: service._id, endpoint },
      {
        ...(down === undefined ? {} : { $set: { demoDown: down } }),
        $push: { checks: { $each: [check], $slice: -60 } },
      },
      { returnDocument: "after" },
    ).lean();
    const checks = saved?.checks ?? [];
    const activeMonitor = service._id;
    const at = check.at;
    if (checks.length >= 3 && checks.slice(-3).every((c) => !c.ok)) {
      const note =
        "Three failed checks in a row. Latest: " +
        (check.code ? "HTTP " + check.code : "no response") +
        ".";
      await Incident.updateOne(
        { activeMonitor, accountId },
        {
          $setOnInsert: {
            activeMonitor,
            services: [activeMonitor],
            title: service.name + " is unavailable",
            owner: "Health monitor",
            severity: "P0",
            status: "Reported",
            createdAt: at,
            timeline: [{ at, status: "Reported", note }],
          },
        },
        { upsert: true, runValidators: true },
      );
    } else if (checks.length >= 2 && checks.slice(-2).every((c) => c.ok)) {
      await Incident.updateOne(
        { activeMonitor, accountId },
        {
          $set: { status: "Resolved", resolvedAt: at },
          $unset: { activeMonitor: 1 },
          $push: {
            timeline: {
              at,
              status: "Resolved",
              note: "Recovered after two successful checks.",
            },
          },
        },
      );
    }
    return check;
  } finally {
    running.delete(id);
  }
}

export function startMonitoring(port: number) {
  let stopping = false;
  let active: Promise<void> | undefined;
  const tick = async () => {
    const enabled = Service.find({ endpoint: { $in: targets } })
      .select("_id")
      .cursor();
    for await (const service of enabled) {
      if (stopping) break;
      await checkEndpoint(String(service._id), port);
    }
  };
  const run = () => {
    if (stopping || active) return;
    active = tick()
      .catch(() =>
        console.error("Monitoring cycle failed; retrying next minute."),
      )
      .finally(() => {
        active = undefined;
      });
  };
  run();
  const timer = setInterval(run, 60000);
  return async () => {
    stopping = true;
    clearInterval(timer);
    await active;
  };
}

export const monitor = Router();
monitor.get("/", async (req, res) => {
  const monitors = await Service.find({
    accountId: res.locals.accountId,
    endpoint: { $exists: true },
  })
    .select(
      req.query.checks === "1"
        ? "name endpoint demoDown checks"
        : "name endpoint demoDown",
    )
    .lean();
  const demo = monitors.find((s) => s.endpoint === "demo");
  res.json({
    targets,
    demoDown: demo?.demoDown ?? false,
    monitors,
    scheduled: process.env.MONITOR_ENABLED !== "false",
  });
});
// A diagnostic check must never count towards an outage or recovery.
monitor.post(
  "/preview",
  rateLimit({
    windowMs: 60000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many connection tests. Wait a minute and retry." },
  }),
  async (req, res) => {
    const { endpoint } = z
      .strictObject({ endpoint: z.string() })
      .parse(req.body);
    if (!approved.includes(endpoint))
      return res
        .status(400)
        .json({ error: "Choose an approved HTTPS health endpoint." });
    res.json(await probe(endpoint, 0, false));
  },
);
monitor.post("/demo", async (req, res) => {
  const { down } = z.strictObject({ down: z.boolean() }).parse(req.body);
  const address = req.socket.address();
  if (!("port" in address)) return res.sendStatus(503);
  const service = await Service.findOne({
    accountId: res.locals.accountId,
    endpoint: "demo",
  }).select("_id");
  if (!service)
    return res.status(404).json({ error: "Add a demo monitor first." });
  const check = await checkEndpoint(String(service._id), address.port, down);
  if (!check)
    return res
      .status(409)
      .json({ error: "A check is running. Retry shortly." });

  res.json(check);
});
