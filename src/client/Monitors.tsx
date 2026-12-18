import { useState } from "react";
import { Activity, RefreshCw } from "lucide-react";
import type { Service } from "../domain.ts";
import { dateTime, request } from "./api.ts";
import "./monitors.css";

type Props = {
  services: Service[];
  config: { demoDown: boolean; targets: string[]; scheduled: boolean };
  refresh: () => void;
  refreshing: boolean;
  add: () => void;
};
export function Monitors({
  services,
  config,
  refresh,
  refreshing,
  add,
}: Props) {
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const monitors = services.filter((s) => s.endpoint);
  async function check(down: boolean) {
    setChecking(true);
    setError("");
    try {
      await request("monitor/demo", { down });
      refresh();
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
        <small>
          {!monitors.length
            ? "Not configured"
            : !config.scheduled
              ? "Scheduler off here"
              : monitors.some((m) => config.targets.includes(m.endpoint!))
                ? "Every 60 seconds"
                : "Paused"}
        </small>
      </div>
      {!monitors.length && (
        <div className="monitor">
          <h3>
            {config.targets.length > 1
              ? "Monitor a deployed app"
              : "No external apps connected"}
          </h3>
          <p className="hint">
            {config.targets.length > 1
              ? "Add a service, select its approved HTTPS URL and test the connection."
              : "The local demo simulates an outage. Manual services are not checked automatically."}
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
        const outdated = last && Date.now() - Date.parse(last.at) > 150000;
        const result = !enabled
          ? "Paused"
          : !last
            ? "Pending"
            : outdated
              ? "Stale"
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
                      (!enabled || !last || outdated
                        ? "P3"
                        : last.ok
                          ? "green"
                          : "red")
                    }
                  >
                    {result}
                  </span>
                </h3>
                <p className="hint">
                  {endpoint === "demo"
                    ? "Simulation · Local demo API"
                    : "External HTTPS · " + endpoint}
                </p>
              </div>
              {last && (
                <div>
                  <strong>
                    {last.code ? "HTTP " + last.code : "No response"} ·{" "}
                    {last.ms} ms
                  </strong>
                  <p className="hint">Last check: {dateTime(last.at)}</p>
                </div>
              )}
            </div>
            <div className="history" aria-hidden="true">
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
            {!!checks.length && (
              <details className="checkDetails">
                <summary>Inspect check history ({checks.length})</summary>
                <div
                  tabIndex={0}
                  role="region"
                  aria-label={name + " check history"}
                >
                  <table>
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Result</th>
                        <th>HTTP</th>
                        <th>Latency</th>
                      </tr>
                    </thead>
                    <tbody>
                      {checks
                        .slice()
                        .reverse()
                        .map((c, index) => (
                          <tr
                            key={index}
                            tabIndex={0}
                            aria-label={
                              new Date(c.at).toLocaleString() +
                              ", " +
                              (c.ok ? "passed" : "failed") +
                              ", " +
                              (c.code ? "HTTP " + c.code : "no response") +
                              ", " +
                              c.ms +
                              " milliseconds"
                            }
                          >
                            <td>
                              <time dateTime={c.at}>
                                {new Date(c.at).toLocaleTimeString("en-GB")}
                              </time>
                            </td>
                            <td>{c.ok ? "Pass" : "Fail"}</td>
                            <td>{c.code || "—"}</td>
                            <td>{c.ms} ms</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
            {endpoint === "demo" && (
              <div className="demoControls">
                <button
                  disabled={checking || refreshing}
                  onClick={() => check(!config.demoDown)}
                >
                  {config.demoDown ? "Restore demo API" : "Simulate outage"}
                </button>
                <button
                  className="link"
                  disabled={checking || refreshing}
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
