import type { IncidentSummary } from "../domain.ts";

export function Week({ incidents }: { incidents: IncidentSummary[] }) {
  const today = new Date();
  const days = Array.from({ length: 7 }, (_, n) => {
    const date = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - 6 + n,
    );
    const next = new Date(date);
    next.setDate(next.getDate() + 1);
    const count = incidents.filter(
      (i) =>
        Date.parse(i.createdAt) >= date.getTime() &&
        Date.parse(i.createdAt) < next.getTime(),
    ).length;
    return { date, count };
  });
  const peak = Math.max(1, ...days.map((d) => d.count));
  return (
    <section className="panel week">
      <div className="heading">
        <h2>Incidents opened</h2>
        <small>Last 7 days</small>
      </div>
      <div className="bars">
        {days.map(({ date, count }, i) => (
          <div
            key={date.toISOString()}
            title={date.toLocaleDateString() + ": " + count + " opened"}
          >
            <strong>{count}</strong>
            <div style={{ height: Math.max(2, (100 * count) / peak) }} />
            <small>
              {i === 6
                ? "Today"
                : date.toLocaleDateString("en-GB", { weekday: "short" })}
            </small>
          </div>
        ))}
      </div>
    </section>
  );
}
