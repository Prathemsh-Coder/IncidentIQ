import { lookup } from "node:dns/promises";
import { get } from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { Router } from "express";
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
let demoDown = false;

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

async function probe(endpoint: string, port: number) {
  const start = performance.now();
  const signal = AbortSignal.timeout(5000);
  let code = 0;
  try {
    if (endpoint === "demo") {
      const response = await fetch(
        "http://127.0.0.1:" + port + "/api/monitor/demo/health",
        { signal, redirect: "manual" },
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
export async function checkEndpoint(endpoint: string, port: number) {
  if (!targets.includes(endpoint) || running.has(endpoint)) return;
  running.add(endpoint);
  try {
    const service = await Service.findOne({ endpoint }).select("name");
    if (!service) return;
    const check = await probe(endpoint, port);
    const saved = await Service.findOneAndUpdate(
      { _id: service._id, endpoint },
      {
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
        { activeMonitor },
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
        { activeMonitor },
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
    running.delete(endpoint);
  }
}

export function startMonitoring(port: number) {
  const tick = async () => {
    const enabled = await Service.distinct("endpoint", {
      endpoint: { $in: targets },
    });
    await Promise.all(enabled.map((endpoint) => checkEndpoint(endpoint, port)));
  };
  const run = () =>
    void tick().catch(() =>
      console.error("Monitoring cycle failed; retrying next minute."),
    );
  run();
  return setInterval(run, 60000);
}

export const monitor = Router();
monitor.get("/", (_req, res) => res.json({ targets, demoDown }));
monitor.get("/demo/health", (_req, res) =>
  res.sendStatus(demoDown ? 503 : 200),
);
monitor.post("/demo", async (req, res) => {
  const { down } = z.strictObject({ down: z.boolean() }).parse(req.body);
  const address = req.socket.address();
  if (!("port" in address)) return res.sendStatus(503);
  if (!(await Service.exists({ endpoint: "demo" })))
    return res.status(404).json({ error: "Add a demo monitor first." });
  if (running.has("demo"))
    return res
      .status(409)
      .json({ error: "A check is running. Retry shortly." });
  demoDown = down;
  const check = await checkEndpoint("demo", address.port);
  res.json(check);
});
