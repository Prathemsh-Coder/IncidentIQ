import { useEffect, useRef, useState } from "react";
import { query } from "./api.ts";
import type { Overview, MonitorConfig } from "../domain.ts";

export const pages = ["Overview", "Incidents", "Services"] as const;
export type Page = (typeof pages)[number];

export function useResource<T>(path: string | null, revision = 0) {
  const [result, setResult] = useState<{
    path: string;
    data: T;
    next: string | null;
  }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const current = result?.path === path ? result : undefined;
  async function load(append = false) {
    if (!path) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const cursor = append && current?.next;
    const suffix = cursor
      ? (path.includes("?") ? "&" : "?") + "after=" + encodeURIComponent(cursor)
      : "";
    setBusy(true);
    setError("");
    try {
      const { data, next } = await query<T>(
        path + suffix,
        undefined,
        controller.signal,
      );
      if (!controller.signal.aborted) {
        const combined =
          append && Array.isArray(current?.data) && Array.isArray(data)
            ? current.data.concat(data)
            : data;
        setResult({ path, data: combined as T, next });
      }
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    if (path) void load();
    else {
      setResult(undefined);
      setBusy(false);
      setError("");
    }
    return () => pending.current?.abort();
  }, [path, revision]);
  return {
    data: current?.data,
    next: current?.next,
    busy,
    error,
    retry: () => load(),
    more: current?.next ? () => load(true) : null,
  };
}

function weekPath() {
  const now = new Date();
  const dates = Array.from({ length: 8 }, (_, i) =>
    new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - 6 + i,
    ).getTime(),
  );
  return "overview?days=" + dates.join(",");
}
export function useWorkspace(page: Page, editing: boolean) {
  const [revision, setRevision] = useState(0);
  const [stamp, setStamp] = useState(() => new Date());
  function refresh() {
    setRevision((v) => v + 1);
    setStamp(new Date());
  }
  const overview = useResource<Overview>(
    page === "Overview" ? weekPath() : null,
    revision,
  );
  const config = useResource<MonitorConfig>(
    page === "Services" ? "monitor?checks=1" : null,
    revision,
  );
  const polling =
    page === "Overview"
      ? overview.data?.monitored
      : !!config.data?.monitors.length;
  useEffect(() => {
    if (!polling || editing) return;
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 15000);
    return () => clearInterval(timer);
  }, [polling, editing, page]);
  return { overview, config, revision, refresh, stamp };
}
