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
export type Service = { _id: string; name: string };
export type Incident = {
  _id: string;
  title: string;
  owner: string;
  severity: Priority;
  services: string[];
  status: Stage;
  createdAt: string;
  resolvedAt?: string;
  timeline: { at: string; status: Stage; note: string }[];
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
