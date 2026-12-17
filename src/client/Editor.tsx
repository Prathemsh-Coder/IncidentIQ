import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import {
  priorities,
  nextStage,
  type Service,
  type Incident,
} from "../domain.ts";
import { dateTime, names, request } from "./api.ts";

export type EditorMode = "service" | "report" | Incident;
export function Editor({
  mode,
  services,
  targets,
  close,
  refresh,
}: {
  mode: EditorMode;
  services: Service[];
  targets: string[];
  close: () => void;
  refresh: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const incident = typeof mode === "object" ? mode : null;
  const next = incident && nextStage(incident.status);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const data = Object.fromEntries(fields);
    setError("");
    setSaving(true);
    try {
      if (mode === "service") {
        if (!data.endpoint) delete data.endpoint;
        await request("services", data);
      } else if (incident)
        await request("incidents/" + incident._id + "/updates", {
          ...data,
          expectedStatus: incident.status,
        });
      else {
        const ids = fields.getAll("services");
        if (!ids.length)
          throw new Error("Select at least one affected service.");
        await request("incidents", { ...data, services: ids });
      }
      close();
      refresh();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }
  return (
    <dialog ref={dialog} aria-labelledby="dialog-heading" onCancel={close}>
      <div className="heading">
        <h2 id="dialog-heading">
          {incident?.title ??
            (mode === "service" ? "Add service" : "Report incident")}
        </h2>
        <button aria-label="Close" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <form onSubmit={submit}>
        {mode === "service" ? (
          <>
            <label>
              Service name
              <input
                name="name"
                required
                minLength={2}
                maxLength={60}
                placeholder="e.g. Billing API"
              />
            </label>
            <label>
              Health check
              <select name="endpoint">
                <option value="">Manual reporting only</option>
                {targets
                  .filter(
                    (target) => !services.some((s) => s.endpoint === target),
                  )
                  .map((target) => (
                    <option key={target} value={target}>
                      {target === "demo"
                        ? "Local demo API (test outages)"
                        : target}
                    </option>
                  ))}
              </select>
            </label>
            <p className="hint">
              Checks run every minute. Each endpoint can be attached to one
              service. Configure approved HTTPS endpoints in MONITOR_URLS.
            </p>
          </>
        ) : incident ? (
          <>
            <p>
              <b className={incident.severity}>{incident.severity}</b>{" "}
              {names(incident.services, services)} · {incident.owner}
            </p>
            <h3>Timeline</h3>
            <ol>
              {incident.timeline.map((event, i) => (
                <li key={i}>
                  <strong>{event.status}</strong>{" "}
                  <small>{dateTime(event.at)}</small>
                  <p>{event.note}</p>
                </li>
              ))}
            </ol>
            {next && (
              <label>
                Status
                <select name="status" defaultValue={incident.status}>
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
                The monitor resolves this incident after two consecutive
                successful checks.
              </p>
            )}
          </>
        ) : (
          <>
            <label>
              Title
              <input
                name="title"
                required
                minLength={3}
                maxLength={120}
                placeholder="What is happening?"
              />
            </label>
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
              <label>
                Owner
                <input
                  name="owner"
                  placeholder="Responder name"
                  required
                  maxLength={60}
                />
              </label>
            </div>
            <fieldset>
              <legend>Affected services</legend>
              {services.map((s) => (
                <label key={s._id}>
                  <input type="checkbox" name="services" value={s._id} />
                  {s.name}
                </label>
              ))}
            </fieldset>
          </>
        )}
        {mode !== "service" && incident?.status !== "Resolved" && (
          <label>
            {incident ? "Update" : "Description"}
            <textarea
              name="note"
              required
              maxLength={1000}
              rows={3}
              placeholder={incident ? "What changed?" : "Describe the impact…"}
            />
          </label>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {incident?.status !== "Resolved" && (
          <button className="primary" disabled={saving}>
            {saving
              ? "Saving…"
              : incident
                ? "Save update"
                : mode === "service"
                  ? "Add service"
                  : "Report incident"}
          </button>
        )}
      </form>
    </dialog>
  );
}
