import type { Overview } from "../domain.ts";
export function Week({ days }: Pick<Overview, "days">) {
  const peak = Math.max(1, ...days.map((d) => d.count));
  return (
    <section className="panel week">
      <div className="heading">
        <h2>Incidents opened</h2>
        <small>Last 7 days</small>
      </div>
      <div className="bars" role="list" aria-label="Incident totals by day">
        {days.map(({ date, count }, i) => {
          const day = new Date(date);
          const label =
            day.toLocaleDateString("en-GB", { dateStyle: "full" }) +
            ": " +
            count +
            " incident" +
            (count === 1 ? "" : "s") +
            " opened";
          return (
            <div
              key={date}
              role="listitem"
              tabIndex={0}
              aria-label={label}
              title={label}
            >
              <strong>{count}</strong>
              <div style={{ height: Math.max(2, (100 * count) / peak) }} />
              <small>
                {i === 6
                  ? "Today"
                  : day.toLocaleDateString("en-GB", { weekday: "short" })}
              </small>
            </div>
          );
        })}
      </div>
    </section>
  );
}
