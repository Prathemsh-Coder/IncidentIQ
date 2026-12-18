import "@fontsource-variable/inter";
import { useState, useRef, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  Layers,
  LayoutDashboard,
  LogOut,
  Plus,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import type { Incident } from "../domain.ts";
import { Account } from "./Account.tsx";
import { Editor, type EditorMode } from "./Editor.tsx";
import { Monitors } from "./Monitors.tsx";
import {
  Failure,
  IncidentList,
  Loading,
  Metrics,
  RecentActivity,
  ServiceList,
} from "./Lists.tsx";
import { Week } from "./Week.tsx";
import { pages, useWorkspace, type Page } from "./useWorkspace.ts";
import { request } from "./api.ts";
import "./style.css";
import "./feedback.css";

const icons = [LayoutDashboard, TriangleAlert, Layers];
function Workspace({ page, go }: { page: Page; go: (p: Page) => void }) {
  const [mode, setMode] = useState<EditorMode | null>(null);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const { overview, config, revision, refresh, stamp } = useWorkspace(
    page,
    !!mode,
  );
  const summary = overview.data;
  const adding = page === "Services" || summary?.total === 0;
  useEffect(() => () => pending.current?.abort(), []);
  async function open(id: string) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setError("");
    try {
      const incident = await request<Incident>(
        "incidents/" + id,
        undefined,
        controller.signal,
      );
      if (!controller.signal.aborted) setMode(incident);
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    }
  }
  function create() {
    pending.current?.abort();
    setMode(adding ? "service" : "report");
  }
  return (
    <main className="wrap">
      <div className="title">
        <div>
          <h1>{page === "Overview" ? "Operations overview" : page}</h1>
          <span className="sync">
            Last refresh{" "}
            {stamp.toLocaleTimeString("en-GB", {
              hour: "2-digit",
              minute: "2-digit",
            })}
            <button aria-label="Refresh data" onClick={refresh}>
              <RefreshCw size={14} />
            </button>
          </span>
        </div>
        <button
          disabled={page === "Overview" && !summary}
          className="primary"
          onClick={create}
        >
          <Plus size={18} />
          {adding ? "Add service" : "Report incident"}
        </button>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {page === "Overview" ? (
        <>
          {overview.error && <Failure {...overview} />}
          {summary ? (
            <Metrics summary={summary} />
          ) : (
            !overview.error && <Loading />
          )}
          <div className="columns">
            <IncidentList
              revision={revision}
              open={open}
              viewAll={() => go("Incidents")}
            />
            <ServiceList revision={revision} viewAll={() => go("Services")} />
          </div>
          {!!summary?.total && (
            <div className="columns historyRow">
              <RecentActivity revision={revision} open={open} />
              <Week days={summary.days} />
            </div>
          )}
        </>
      ) : page === "Incidents" ? (
        <IncidentList revision={revision} open={open} />
      ) : (
        <>
          {config.error && <Failure {...config} />}
          {config.data ? (
            <Monitors
              services={config.data.monitors}
              config={config.data}
              refreshing={config.busy}
              refresh={refresh}
              add={create}
            />
          ) : (
            !config.error && <Loading />
          )}
          <ServiceList revision={revision} />
        </>
      )}
      {mode && (
        <Editor
          mode={mode}
          close={() => setMode(null)}
          refresh={refresh}
          addService={() => setMode("service")}
        />
      )}
    </main>
  );
}
function App({ email, logout }: { email: string; logout: () => void }) {
  const [page, go] = useState<Page>("Overview");
  return (
    <>
      <header>
        <div className="wrap">
          <div className="brand">
            <span>
              <Activity size={22} />
            </span>
            IncidentIQ
          </div>
          <nav>
            {pages.map((p, i) => {
              const Icon = icons[i]!;
              return (
                <button
                  key={p}
                  aria-current={page === p ? "page" : undefined}
                  onClick={() => go(p)}
                >
                  <Icon size={16} />
                  {p}
                </button>
              );
            })}
          </nav>
          <div className="accountBar">
            <span title={email}>{email}</span>
            <button onClick={logout}>
              <LogOut size={16} />
              Sign out
            </button>
          </div>
        </div>
      </header>
      <Workspace page={page} key={page} go={go} />
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <Account>
    {(user, logout) => <App email={user.email} logout={logout} />}
  </Account>,
);
