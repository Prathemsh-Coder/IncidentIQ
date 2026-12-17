import { useState } from "react";
import { Activity, RefreshCw } from "lucide-react";
import type { Service } from "../domain.ts";
import { dateTime, request } from "./api.ts";
import "./monitors.css";

type Props = {
  services: Service[];
  config: { demoDown: boolean; targets: string[] };
  refresh: () => Promise<void>;
  add: () => void;
};
export function Monitors({ services, config, refresh, add }: Props) {
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const monitors = services.filter((s) => s.endpoint);
  async function check(down: boolean) {
    setChecking(true);
    setError("");
    try {
      await request("monitor/demo", { down });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setChecking(false);
    }
  }
  return (
    <section className="panel monitors">
      <div className="heading">
        <h2>
          <Activity size={18} /> Endpoint checks
        </h2>
        <small>Every 60 seconds</small>
      </div>
      {!monitors.length && (
        <div className="monitor">
          <h3>Try a live health check</h3>
          <p className="hint">
            Add a service and choose the local demo API to test an outage
            without affecting a real site.
          </p>
          <button className="link" onClick={add}>
            Set up a monitor →
          </button>
        </div>
      )}
      {monitors.map(({ _id, name, endpoint, checks = [] }) => {
        const last = checks.at(-1);
        const successes = checks.filter((c) => c.ok).length;
        const enabled = config.targets.includes(endpoint!);
        const result = !enabled
          ? "Paused"
          : !last
            ? "Pending"
            : last.ok
              ? "Passing"
              : "Failing";
        return (
          <div key={_id} className="monitor">
            <div className="monitorTop">
              <div>
                <h3>
                  {name}{" "}
                  <span
                    className={
                      "badge " +
                      (!enabled || !last ? "P3" : last.ok ? "green" : "red")
                    }
                  >
                    {result}
                  </span>
                </h3>
                <p className="hint">
                  {endpoint === "demo"
                    ? "Local demo · /api/monitor/demo/health"
                    : endpoint}
                </p>
              </div>
              {last && (
                <div>
                  <strong>
                    {last.code ? "HTTP " + last.code : "No response"} ·{" "}
                    {last.ms} ms
                  </strong>
                  <p className="hint">{dateTime(last.at)}</p>
                </div>
              )}
            </div>
            <div className="history" aria-label="Last 60 check results">
              {Array.from({ length: 60 }, (_, i) => {
                const sample = checks[checks.length - 60 + i];
                return (
                  <i
                    key={i}
                    className={sample ? (sample.ok ? "pass" : "fail") : ""}
                    title={
                      sample
                        ? dateTime(sample.at) +
                          " · " +
                          (sample.code || "No response") +
                          " · " +
                          sample.ms +
                          " ms"
                        : "No sample"
                    }
                  />
                );
              })}
            </div>
            <div className="monitorTop hint">
              <span>
                {checks.length
                  ? successes +
                    " of " +
                    checks.length +
                    " passed · " +
                    ((100 * successes) / checks.length).toFixed(1) +
                    "% success"
                  : "Waiting for the first check"}
              </span>
              <span>Latest →</span>
            </div>
            {endpoint === "demo" && (
              <div className="demoControls">
                <button
                  disabled={checking}
                  onClick={() => check(!config.demoDown)}
                >
                  {config.demoDown ? "Restore demo API" : "Simulate outage"}
                </button>
                <button
                  className="link"
                  disabled={checking}
                  onClick={() => check(config.demoDown)}
                >
                  <RefreshCw size={14} /> Check now
                </button>
                <span className="hint" role="status">
                  {checking
                    ? "Checking…"
                    : config.demoDown
                      ? "Demo returns HTTP 503"
                      : "Demo returns HTTP 200"}
                </span>
              </div>
            )}
          </div>
        );
      })}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!!monitors.length && (
        <p className="monitorFoot hint">
          Three consecutive failures open a P0 incident. Two successful checks
          close it. Manual incidents stay open.
        </p>
      )}
    </section>
  );
}
