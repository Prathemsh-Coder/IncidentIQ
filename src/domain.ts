export const stages = [
  "Reported",
  "Investigating",
  "Identified",
  "Monitoring",
  "Resolved",
] as const;
export const priorities = ["P0", "P1", "P2", "P3"] as const;
export type Stage = (typeof stages)[number];
export type Priority = (typeof priorities)[number];
export type Check = { at: string; code: number; ms: number; ok: boolean };
export type Service = {
  _id: string;
  name: string;
  endpoint?: string;
  checks?: Check[];
};
export type Incident = {
  _id: string;
  title: string;
  owner: string;
  activeMonitor?: string;
  severity: Priority;
  services: string[];
  serviceNames?: string[];
  status: Stage;
  createdAt: string;
  resolvedAt?: string;
  timeline: { at: string; status: Stage; note: string }[];
};
export type IncidentSummary = Omit<Incident, "timeline">;
export type ServiceRow = Service & {
  paused: boolean;
  active: number;
  health: "Operational" | "Degraded" | "Outage";
};
export type MonitorConfig = {
  scheduled: boolean;
  targets: string[];
  demoDown: boolean;
  monitors: Service[];
};
export type Overview = {
  total: number;
  monitored: boolean;
  healthy: number;
  active: number;
  critical: number;
  mttr: number | null;
  days: { date: string; count: number }[];
};
export type ActivityItem = Pick<Incident, "_id" | "title"> & {
  event: Incident["timeline"][number];
};

export function nextStage(status: Stage): Stage | undefined {
  return stages[stages.indexOf(status) + 1];
}

export function serviceHealth(
  id: string,
  incidents: Pick<Incident, "status" | "services" | "severity">[],
) {
  const active = incidents.filter(
    (i) => i.status !== "Resolved" && i.services.includes(id),
  );
  if (active.some((i) => i.severity === "P0")) return "Outage";
  return active.length ? "Degraded" : "Operational";
}
