import { endpointHint, normalizeEndpoint } from "../endpoint.ts";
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
  const [selected, setSelected] = useState("url");
  const [input, setInput] = useState("");
  const endpoint = normalizeEndpoint(input);
  const attached = new Set(config.data?.monitors.map((m) => m.endpoint));
  const duplicate = endpoint && attached.has(endpoint);
  const error = duplicate
    ? "This endpoint already has a monitor."
    : endpoint
      ? undefined
      : input.trim()
        ? endpointHint
        : errors.endpoint;
  const available = config.data?.targets.filter((t) => !attached.has(t));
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
        <select value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="url">Website or API URL</option>
          <option value="manual">Manual reporting only</option>
          {available?.includes("demo") && (
            <option value="demo">Local demo API (test outages)</option>
          )}
        </select>
      </label>
      {selected === "manual" ? (
        <p className="hint">
          Manual only. No website is contacted. You report incidents yourself.
        </p>
      ) : selected === "demo" ? (
        <p className="hint">
          <input type="hidden" name="demo" value="true" />
          Simulation only. The built-in demo returns 200 or 503 without
          contacting your deployed apps.
        </p>
      ) : (
        <>
          <div className="field">
            <label htmlFor="endpoint">Health endpoint URL</label>
            <input
              id="endpoint"
              name="endpoint"
              type="url"
              inputMode="url"
              spellCheck={false}
              required
              autoComplete="off"
              maxLength={2048}
              placeholder="https://api.example.com/health"
              list="presets"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-invalid={!!error}
              aria-describedby={
                error ? "endpoint-error endpoint-help" : "endpoint-help"
              }
            />
            <datalist id="presets">
              {available
                ?.filter((t) => t !== "demo")
                .map((t) => (
                  <option key={t} value={t} />
                ))}
            </datalist>
            <FieldError name="endpoint" message={error} />
            <small id="endpoint-help">
              Use a public HTTPS endpoint you manage. Leave out secrets and
              query strings.
            </small>
          </div>
          <ConnectionTest
            key={input}
            endpoint={duplicate ? "" : (endpoint ?? "")}
          />
        </>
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
      <button
        type="button"
        className="link"
        disabled={busy || !endpoint}
        onClick={test}
      >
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
