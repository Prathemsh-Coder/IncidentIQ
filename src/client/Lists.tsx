import { useState, useEffect } from "react";
import {
  ArrowRight,
  ChevronRight,
  Search,
  RadioTower,
  TriangleAlert,
  CircleCheck,
  Clock3,
} from "lucide-react";
import {
  priorities,
  stages,
  type Overview,
  type ServiceRow,
  type IncidentSummary,
  type ActivityItem,
} from "../domain.ts";
import { dateTime } from "./api.ts";
import { useResource } from "./useWorkspace.ts";

export function Loading() {
  return (
    <div className="skeleton" role="status" aria-label="Loading records">
      <i />
      <i />
      <i />
    </div>
  );
}
export function Failure({
  error,
  retry,
}: {
  error: string;
  retry: () => void;
}) {
  return (
    <p className="error" role="alert">
      {error}{" "}
      <button type="button" onClick={retry}>
        Retry
      </button>
    </p>
  );
}

export function Metrics({ summary: s }: { summary: Overview }) {
  const cards = [
    {
      label: "Active incidents",
      value: s.active,
      icon: RadioTower,
      color: "blue",
    },
    {
      label: "Critical incidents",
      value: s.critical,
      icon: TriangleAlert,
      color: "red",
    },
    {
      label: "No open incidents",
      value: s.healthy,
      unit: "/ " + s.total,
      icon: CircleCheck,
      color: "green",
    },
    {
      label: "Avg. resolution",
      value: s.mttr ?? "—",
      unit: s.mttr === null ? "" : "min",
      icon: Clock3,
      color: "purple",
    },
  ];
  return (
    <section className="stats">
      {cards.map(({ label, value, unit, icon: Icon, color }) => (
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
  );
}

type ListProps = { revision: number; viewAll?: () => void };
type Open = { open: (id: string) => void };
export function IncidentList({ revision, viewAll, open }: ListProps & Open) {
  const [q, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [severity, setSeverity] = useState("");
  const [status, setStatus] = useState(viewAll ? "Active" : "All");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);
  const params = new URLSearchParams({ limit: viewAll ? "5" : "25", status });
  if (search) params.set("q", search);
  if (severity) params.set("severity", severity);
  const list = useResource<IncidentSummary[]>("incidents?" + params, revision);
  return (
    <section className="panel incidents">
      <div className="heading">
        <h2>{viewAll ? "Active incidents" : "Incident history"}</h2>
        {viewAll && (
          <button className="link" onClick={viewAll}>
            View all <ArrowRight size={15} />
          </button>
        )}
      </div>
      <div className={"filters" + (viewAll ? " compact" : "")}>
        {!viewAll && (
          <label>
            <Search size={16} />
            <input
              type="search"
              aria-label="Search incidents"
              maxLength={120}
              placeholder="Search title, service, owner…"
              value={q}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        )}
        <select
          value={severity}
          onChange={(e) => setSeverity(e.target.value)}
          aria-label="Severity filter"
        >
          <option value="">All severities</option>
          {priorities.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <select
          value={status}
          aria-label="Status filter"
          onChange={(e) => setStatus(e.target.value)}
        >
          {!viewAll && <option>All</option>}
          <option value="Active">Active</option>
          {stages
            .filter((s) => !viewAll || s !== "Resolved")
            .map((s) => (
              <option key={s}>{s}</option>
            ))}
        </select>
      </div>
      {list.error && <Failure {...list} />}
      {!list.data && !list.error && <Loading />}
      {list.data?.map((i) => (
        <button className="incident" key={i._id} onClick={() => open(i._id)}>
          <b className={i.severity}>{i.severity}</b>
          <span>
            <strong>{i.title}</strong>
            <small>
              {i.serviceNames?.join(", ")} · {i.owner} · {dateTime(i.createdAt)}
            </small>
          </span>
          <span className={"badge " + i.status}>{i.status}</span>
          <ChevronRight size={17} />
        </button>
      ))}
      {list.data?.length === 0 && (
        <p className="empty">
          {viewAll && !severity && status === "Active"
            ? "No active incidents."
            : "No matching incidents."}
        </p>
      )}
      {list.more && !viewAll && (
        <button className="more" disabled={list.busy} onClick={list.more}>
          {list.busy ? "Loading…" : "Load more incidents"}
        </button>
      )}
    </section>
  );
}

function checkLabel(service: ServiceRow) {
  if (!service.endpoint) return "Manual only";
  const kind = service.endpoint === "demo" ? "Demo API" : "HTTPS";
  const last = service.checks?.at(-1);
  if (service.paused) return kind + " · paused";
  if (!last) return kind + " · waiting for check";
  if (Date.now() - Date.parse(last.at) > 150000)
    return kind + " · stale result";
  return kind + " · " + (last.code ? "HTTP " + last.code : "no response");
}
export function ServiceList({ revision, viewAll }: ListProps) {
  const [cursors, setCursors] = useState<string[]>([]);
  const after = cursors.at(-1);
  const list = useResource<ServiceRow[]>(
    "services?health=1&limit=" +
      (viewAll ? 6 : 25) +
      (after ? "&after=" + after : ""),
    revision,
  );
  return (
    <section className="panel services">
      <div className="heading">
        <h2>Service incidents</h2>
        {viewAll && (
          <button className="link" onClick={viewAll}>
            Manage <ArrowRight size={15} />
          </button>
        )}
      </div>
      {list.error && <Failure {...list} />}
      {!list.data && !list.error && <Loading />}
      {list.data?.map((s) => (
        <div className="service" key={s._id}>
          <strong>
            {s.name}
            <small>
              {checkLabel(s)} · {s.active} open
            </small>
          </strong>
          <span
            className={s.health === "Operational" ? "clearStatus" : s.health}
          >
            {s.health === "Operational" ? "None open" : s.health}
          </span>
        </div>
      ))}
      {list.data?.length === 0 && (
        <p className="empty">
          Add your first service to start tracking incidents.
        </p>
      )}
      {!viewAll && (after || list.next) && (
        <div className="heading">
          <button
            className="link"
            disabled={!after || list.busy}
            onClick={() => setCursors(cursors.slice(0, -1))}
          >
            Previous
          </button>
          <small>Page {cursors.length + 1}</small>
          <button
            className="link"
            disabled={!list.next || list.busy}
            onClick={() => list.next && setCursors([...cursors, list.next])}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
export function RecentActivity({ revision, open }: Open & ListProps) {
  const list = useResource<ActivityItem[]>("activity", revision);
  return (
    <section className="panel activity">
      <div className="heading">
        <h2>Recent activity</h2>
      </div>
      {list.error && <Failure {...list} />}
      {!list.data && !list.error && <Loading />}
      {list.data?.map(({ event, _id, title }, n) => (
        <button key={n} onClick={() => open(_id)}>
          <span className={"dot " + event.status} />
          <span>
            <strong>{title}</strong> <span>· {event.note}</span>
          </span>
          <small>{dateTime(event.at)}</small>
        </button>
      ))}
      {list.data?.length === 0 && (
        <p className="empty">Updates will appear here.</p>
      )}
    </section>
  );
}
