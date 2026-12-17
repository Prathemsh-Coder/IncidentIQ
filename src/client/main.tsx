import { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowRight,
  ChevronRight,
  CircleCheck,
  Clock3,
  Layers,
  LayoutDashboard,
  Plus,
  RefreshCw,
  Search,
  LogOut,
  TriangleAlert,
  RadioTower,
} from "lucide-react";
import {
  serviceHealth,
  type Incident,
  type Service,
  type IncidentSummary,
  type ActivityItem,
} from "../domain.ts";
import { Editor, type EditorMode } from "./Editor.tsx";
import { Account } from "./Account.tsx";
import { Week } from "./Week.tsx";
import { Monitors } from "./Monitors.tsx";
import { dateTime, names, request, summaries } from "./api.ts";
import "./style.css";

const pages = ["Overview", "Incidents", "Services"] as const;
type Page = (typeof pages)[number];
const icons = [LayoutDashboard, TriangleAlert, Layers];
function App({ email, logout }: { email: string; logout: () => void }) {
  const [page, setPage] = useState<Page>("Overview");
  const [services, setServices] = useState<Service[]>([]);
  const [incidents, setIncidents] = useState<IncidentSummary[]>([]);
  const [recent, setRecent] = useState<ActivityItem[]>([]);
  const fetchNumber = useRef(0);
  const [mode, setMode] = useState<EditorMode | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [synced, setSynced] = useState("");
  const [monitor, setMonitor] = useState<{
    targets: string[];
    demoDown: boolean;
  }>({ targets: [], demoDown: false });
  async function refresh() {
    const current = ++fetchNumber.current;
    setBusy(true);
    try {
      const [s, i, config, activity] = await Promise.all([
        summaries<Service>(
          page === "Services" ? "services?checks=1" : "services",
        ),
        summaries<IncidentSummary>("incidents"),
        request<typeof monitor>("monitor"),
        page === "Overview" ? request<ActivityItem[]>("activity") : [],
      ]);
      if (current !== fetchNumber.current) return;
      setRecent(activity);
      setMonitor(config);
      setServices(s.sort((a, b) => a.name.localeCompare(b.name)));
      setIncidents(
        i.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
      );
      setError("");
      setSynced(
        new Date().toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      );
    } catch (e) {
      if (current === fetchNumber.current) setError((e as Error).message);
    } finally {
      if (current === fetchNumber.current) setBusy(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, [page]);
  useEffect(() => {
    if (mode || busy || !services.some((s) => s.endpoint)) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 15000);
    return () => clearInterval(timer);
  }, [mode, busy, services]);
  function go(p: Page) {
    setPage(p);
    setQuery("");
    setFilter("All");
  }
  const overview = page === "Overview";
  const active = incidents.filter((i) => i.status !== "Resolved");
  const closed = incidents.filter((i) => i.resolvedAt);
  const mttr = closed.length
    ? Math.round(
        closed.reduce(
          (sum, i) => sum + Date.parse(i.resolvedAt!) - Date.parse(i.createdAt),
          0,
        ) /
          closed.length /
          60000,
      )
    : null;
  const health = services.map((s) => ({
    ...s,
    health: serviceHealth(s._id, active),
  }));
  const healthy = health.filter((s) => s.health === "Operational").length;
  const matches = incidents.filter(
    (i) =>
      (filter === "All" ||
        (filter === "Resolved") === (i.status === "Resolved")) &&
      [i.title, i.owner, i.severity, i.status, names(i.services, services)]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  const list = overview ? active : matches;
  const stats = [
    {
      label: "Active incidents",
      value: active.length,
      icon: RadioTower,
      color: "blue",
    },
    {
      label: "Critical incidents",
      value: active.filter((i) => i.severity === "P0").length,
      icon: TriangleAlert,
      color: "red",
    },
    {
      label: "Healthy services",
      value: healthy,
      unit: "/ " + services.length,
      icon: CircleCheck,
      color: "green",
    },
    {
      label: "Avg. resolution",
      value: mttr ?? "—",
      unit: mttr === null ? "" : "min",
      icon: Clock3,
      color: "purple",
    },
  ];
  async function openIncident(id: string) {
    try {
      setMode(await request<Incident>("incidents/" + id));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const addingService = page === "Services" || !services.length;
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
                  aria-current={p === page ? "page" : undefined}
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
      <main className="wrap">
        <div className="title">
          <div>
            <h1>{overview ? "Operations overview" : page}</h1>
            <span className="sync">
              {synced ? "Updated at " + synced : "Connecting to workspace"}
              <button
                disabled={busy}
                aria-label="Refresh data"
                onClick={refresh}
              >
                <RefreshCw size={14} />
              </button>
            </span>
          </div>
          <button
            disabled={!synced || busy}
            className="primary"
            onClick={() => setMode(addingService ? "service" : "report")}
          >
            <Plus size={18} />
            {addingService ? "Add service" : "Report incident"}
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error} <button onClick={refresh}>Retry</button>
          </p>
        )}
        {!synced ? (
          busy && <p>Loading your workspace…</p>
        ) : (
          <>
            {overview && (
              <section className="stats">
                {stats.map(({ label, value, unit, icon: Icon, color }) => (
                  <article key={label}>
                    <div>
                      <span>{label}</span>
                      <strong>
                        {value} <small>{unit}</small>
                      </strong>
                    </div>
                    <span className={"tile " + color}>
                      <Icon size={21} />
                    </span>
                  </article>
                ))}
              </section>
            )}
            {page === "Services" && (
              <Monitors
                services={services}
                config={monitor}
                refresh={refresh}
                add={() => setMode("service")}
              />
            )}
            <div className={overview ? "columns" : ""}>
              {page !== "Services" && (
                <section className="panel incidents">
                  <div className="heading">
                    <h2>
                      {overview ? "Active incidents" : "Incident history"}{" "}
                      <small className="count">{list.length}</small>
                    </h2>
                    {overview && (
                      <button className="link" onClick={() => go("Incidents")}>
                        View all <ArrowRight size={15} />
                      </button>
                    )}
                  </div>
                  {!overview && (
                    <div className="filters">
                      <label>
                        <Search size={16} />
                        <input
                          type="search"
                          aria-label="Search incidents"
                          placeholder="Search title, service, owner…"
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                        />
                      </label>
                      <select
                        value={filter}
                        aria-label="Status filter"
                        onChange={(e) => setFilter(e.target.value)}
                      >
                        <option>All</option>
                        <option>Active</option>
                        <option>Resolved</option>
                      </select>
                    </div>
                  )}
                  {list.map((i) => (
                    <button
                      className="incident"
                      key={i._id}
                      onClick={() => openIncident(i._id)}
                    >
                      <b className={i.severity}>{i.severity}</b>
                      <span>
                        <strong>{i.title}</strong>
                        <small>
                          {names(i.services, services)} · {i.owner} ·{" "}
                          {dateTime(i.createdAt)}
                        </small>
                      </span>
                      <span className={"badge " + i.status}>{i.status}</span>
                      <ChevronRight size={17} />
                    </button>
                  ))}
                  {!list.length && (
                    <p className="empty">
                      {overview
                        ? "No active incidents."
                        : "No matching incidents."}
                    </p>
                  )}
                </section>
              )}
              {page !== "Incidents" && (
                <section className="panel services">
                  <div className="heading">
                    <h2>Service health</h2>
                    {overview && (
                      <button className="link" onClick={() => go("Services")}>
                        Manage <ArrowRight size={15} />
                      </button>
                    )}
                  </div>
                  {health.map((s) => (
                    <div className="service" key={s._id}>
                      <strong>
                        {s.name} {s.endpoint && <small> · monitored</small>}
                      </strong>
                      <span className={s.health}>{s.health}</span>
                    </div>
                  ))}
                  {!health.length && (
                    <p className="empty">
                      Add your first service to start tracking incidents.
                    </p>
                  )}
                </section>
              )}
            </div>
            {overview && !!services.length && (
              <div className="columns historyRow">
                <section className="panel activity">
                  <div className="heading">
                    <h2>Recent activity</h2>
                  </div>
                  {recent.map(({ event, _id, title }, n) => (
                    <button key={n} onClick={() => openIncident(_id)}>
                      <span className={"dot " + event.status} />
                      <span>
                        <strong>{title}</strong> <span>· {event.note}</span>
                      </span>
                      <small>{dateTime(event.at)}</small>
                    </button>
                  ))}
                  {!recent.length && (
                    <p className="empty">Updates will appear here.</p>
                  )}
                </section>
                <Week incidents={incidents} />
              </div>
            )}
          </>
        )}
      </main>
      {mode && (
        <Editor
          mode={mode}
          services={services}
          targets={monitor.targets}
          close={() => setMode(null)}
          refresh={refresh}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <Account>
    {(user, logout) => <App email={user.email} logout={logout} />}
  </Account>,
);
