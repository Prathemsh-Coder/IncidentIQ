import { useEffect, useRef, useState, type FormEvent } from "react";
import { endpointHint, normalizeEndpoint } from "../endpoint.ts";
import { X } from "lucide-react";
import type { Incident } from "../domain.ts";
import { ApiError, request } from "./api.ts";
import {
  ServiceFields,
  ReportFields,
  UpdateFields,
  TextField,
  type Errors,
} from "./Fields.tsx";

export type EditorMode = "service" | "report" | Incident;
type Props = {
  mode: EditorMode;
  close: () => void;
  refresh: () => void;
  addService: () => void;
};
function validate(fields: FormData, mode: EditorMode) {
  const errors: Errors = {};
  function check(name: string, label: string, min: number, max: number) {
    const text = String(fields.get(name) ?? "");
    if (!text.trim()) errors[name] = "Enter " + label + ".";
    else if (text.trim().length < min)
      errors[name] = "Use at least " + min + " characters.";
    else if (text.length > max)
      errors[name] = "Use no more than " + max + " characters.";
  }
  if (mode === "service") {
    check("name", "a service name", 2, 60);
    const endpoint = fields.get("endpoint");
    if (endpoint !== null && !normalizeEndpoint(String(endpoint)))
      errors.endpoint = endpointHint;
  } else
    check("note", mode === "report" ? "a description" : "an update", 1, 1000);
  if (mode === "report") {
    check("title", "a title", 3, 120);
    check("owner", "an owner", 1, 60);
    const count = fields.getAll("services").length;
    if (count < 1 || count > 25)
      errors.services = "Select 1 to 25 affected services.";
  }
  return errors;
}

export function Editor({ mode, close, refresh, addService }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  const [incident, setIncident] = useState(
    typeof mode === "object" ? mode : null,
  );
  const [error, setError] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const resolved = incident?.status === "Resolved";
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function review() {
    if (!incident || locked.current) return;
    locked.current = true;
    setSaving(true);
    try {
      const latest = await request<Incident>("incidents/" + incident._id);
      setIncident(latest);
      setError("");
      setConflict(false);
      setReviewed(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      locked.current = false;
      setSaving(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current || conflict || resolved) return;
    const fields = new FormData(event.currentTarget);
    const issues = validate(fields, mode);
    setErrors(issues);
    setError("");
    const first = Object.keys(issues)[0];
    if (first) {
      event.currentTarget
        .querySelector<HTMLElement>('[name="' + first + '"]')
        ?.focus();
      return;
    }
    locked.current = true;
    setSaving(true);
    setReviewed(false);
    const data = Object.fromEntries(fields);
    try {
      if (mode === "service") {
        await request("services", {
          name: data.name,
          endpoint: data.demo ? "demo" : data.endpoint,
        });
      } else if (incident)
        await request("incidents/" + incident._id + "/updates", {
          ...data,
          expectedStatus: incident.status,
        });
      else
        await request("incidents", {
          ...data,
          services: fields.getAll("services"),
        });
      close();
      refresh();
    } catch (e) {
      if (e instanceof ApiError && e.code === "STALE_STATUS") setConflict(true);
      setError((e as Error).message);
    } finally {
      locked.current = false;
      setSaving(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="dialog-heading"
      onCancel={(e) => {
        if (locked.current) e.preventDefault();
        else close();
      }}
    >
      <div className="heading">
        <h2 id="dialog-heading">
          {incident?.title ??
            (mode === "service" ? "Add service" : "Report incident")}
        </h2>
        <button aria-label="Close" disabled={saving} onClick={close}>
          <X size={18} />
        </button>
      </div>
      <form
        onSubmit={submit}
        noValidate
        onChange={(e) => {
          const name = e.target.name;
          if (errors[name]) setErrors({ ...errors, [name]: "" });
        }}
      >
        {mode === "service" ? (
          <ServiceFields errors={errors} />
        ) : incident ? (
          <UpdateFields incident={incident} />
        ) : (
          <ReportFields
            errors={errors}
            addService={() => {
              setErrors({});
              setError("");
              addService();
            }}
          />
        )}
        {mode !== "service" && (!resolved || reviewed) && (
          <TextField
            name="note"
            readOnly={resolved}
            label={incident ? "Update" : "Description"}
            max={1000}
            placeholder={incident ? "What changed?" : "Describe the impact…"}
            error={errors.note}
          />
        )}
        {reviewed && (
          <p className="review" role="status">
            Latest status: {incident?.status}.{" "}
            {resolved
              ? "This incident is closed. Copy your draft before leaving."
              : "Draft preserved. Review the timeline and choose how to save your update."}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {conflict ? (
          <button
            type="button"
            disabled={saving}
            className="primary"
            onClick={review}
          >
            {saving ? "Loading…" : "Review latest incident"}
          </button>
        ) : (
          !resolved && (
            <button className="primary" disabled={saving}>
              {saving
                ? "Saving…"
                : incident
                  ? "Save update"
                  : mode === "service"
                    ? "Add service"
                    : "Report incident"}
            </button>
          )
        )}
      </form>
    </dialog>
  );
}
