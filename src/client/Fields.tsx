import { useState } from "react";
import {
  priorities,
  nextStage,
  type MonitorConfig,
  type Service,
  type Incident,
  type Check,
} from "../domain.ts";
import { dateTime, request } from "./api.ts";
import { useResource } from "./useWorkspace.ts";
import { Failure, Loading } from "./Lists.tsx";

export type Errors = Record<string, string>;
export function FieldError({
  name,
  message,
}: {
  name: string;
  message?: string;
}) {
  return message ? (
    <small className="fieldError" id={name + "-error"} role="alert">
      {message}
    </small>
  ) : null;
}
type TextProps = {
  name: string;
  label: string;
  max: number;
  placeholder: string;
  error?: string;
  readOnly?: boolean;
};
export function TextField({
  name,
  label,
  max,
  placeholder,
  error,
  readOnly,
}: TextProps) {
  const [value, setValue] = useState("");
  const props = {
    id: name,
    name,
    placeholder,
    required: true,
    readOnly,
    value,
    "aria-invalid": !!error || value.length > max,
    "aria-describedby": name + "-count" + (error ? " " + name + "-error" : ""),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setValue(e.target.value),
  };
  return (
    <div className="field">
      <div className="fieldTop">
        <label htmlFor={name}>{label}</label>
        <small
          id={name + "-count"}
          className={value.length > max ? "fieldError" : ""}
        >
          {value.length}/{max}
        </small>
      </div>
      {name === "note" ? (
        <textarea rows={3} {...props} />
      ) : (
        <input {...props} />
      )}
      <FieldError name={name} message={error} />
    </div>
  );
}
export function ServiceFields({ errors }: { errors: Errors }) {
  const config = useResource<MonitorConfig>("monitor");
  const [selected, setSelected] = useState("");
  const available = config.data?.targets.filter(
    (t) => !config.data?.monitors.some((m) => m.endpoint === t),
  );
  return (
    <>
      <TextField
        name="name"
        label="Service name"
        max={60}
        placeholder="e.g. Billing API"
        error={errors.name}
      />
      {config.error && <Failure {...config} />}
      <label>
        Health check
        <select
          name="endpoint"
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          disabled={!config.data}
        >
          <option value="">
            {config.busy ? "Loading endpoints…" : "Manual reporting only"}
          </option>
          {available
            ?.filter((t) => t !== "demo")
            .map((target) => (
              <option key={target} value={target}>
                {target}
              </option>
            ))}
          {available?.includes("demo") && (
            <option value="demo">Local demo API (test outages)</option>
          )}
        </select>
      </label>
      {!selected ? (
        <p className="hint">
          Manual only. No website is contacted. You report incidents yourself.
        </p>
      ) : selected === "demo" ? (
        <p className="hint">
          Simulation only. The built-in demo returns 200 or 503 without
          contacting your deployed apps.
        </p>
      ) : (
        <ConnectionTest key={selected} endpoint={selected} />
      )}
      {config.data && config.data.targets.length === 1 && (
        <p className="hint">
          No external endpoints configured. Add your HTTPS health URLs to
          MONITOR_URLS on the server and restart it.
        </p>
      )}
    </>
  );
}
function ConnectionTest({ endpoint }: { endpoint: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Check>();
  const [error, setError] = useState("");
  async function test() {
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      setResult(await request<Check>("monitor/preview", { endpoint }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="connectionTest">
      <p className="hint">
        After saving, IncidentIQ sends a GET every minute. HTTP 2xx within 5
        seconds passes.
      </p>
      <button type="button" className="link" disabled={busy} onClick={test}>
        {busy ? "Testing…" : "Test connection"}
      </button>
      {result && (
        <p role="status" className={result.ok ? "Operational" : "Outage"}>
          {result.ok ? "Passed" : "Failed"} ·{" "}
          {result.code ? "HTTP " + result.code : "No response"} · {result.ms} ms
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}
export function ReportFields({
  errors,
  addService,
}: {
  errors: Errors;
  addService: () => void;
}) {
  const services = useResource<Service[]>("services?limit=25");
  return (
    <>
      <TextField
        name="title"
        label="Title"
        max={120}
        placeholder="What is happening?"
        error={errors.title}
      />
      <div className="pair">
        <label>
          Severity
          <select name="severity" defaultValue="P2">
            {priorities.map((p, i) => (
              <option key={p} value={p}>
                {p} · {["Critical", "High", "Medium", "Low"][i]}
              </option>
            ))}
          </select>
        </label>
        <TextField
          name="owner"
          label="Owner"
          max={60}
          placeholder="Responder name"
          error={errors.owner}
        />
      </div>
      <div>
        <fieldset
          aria-invalid={!!errors.services}
          aria-describedby={errors.services ? "services-error" : undefined}
        >
          <legend>Affected services</legend>
          {services.data?.map((s) => (
            <label key={s._id}>
              <input type="checkbox" name="services" value={s._id} />
              {s.name}
            </label>
          ))}
          {services.data?.length === 0 && (
            <button type="button" className="link" onClick={addService}>
              Add your first service
            </button>
          )}
          {services.busy && <Loading />}
          {services.more && (
            <button
              type="button"
              className="link"
              disabled={services.busy}
              onClick={services.more}
            >
              Load more services
            </button>
          )}
        </fieldset>
        {services.error && <Failure {...services} />}
        <FieldError name="services" message={errors.services} />
      </div>
    </>
  );
}
export function UpdateFields({ incident }: { incident: Incident }) {
  const next = nextStage(incident.status);
  return (
    <>
      <p>
        <b className={incident.severity}>{incident.severity}</b>{" "}
        {incident.serviceNames?.join(", ")} · {incident.owner}
      </p>
      <h3>Timeline</h3>
      <ol>
        {incident.timeline.map((event, i) => (
          <li key={i}>
            <strong>{event.status}</strong> <small>{dateTime(event.at)}</small>
            <p>{event.note}</p>
          </li>
        ))}
      </ol>
      {next && (
        <label>
          Status
          <select
            key={incident.status}
            name="status"
            defaultValue={incident.status}
          >
            <option value={incident.status}>
              {incident.status} — add a note
            </option>
            {!(incident.activeMonitor && next === "Resolved") && (
              <option value={next}>Move to {next}</option>
            )}
          </select>
        </label>
      )}
      {incident.activeMonitor && (
        <p className="hint">
          The monitor resolves this incident after two consecutive successful
          checks.
        </p>
      )}
    </>
  );
}
