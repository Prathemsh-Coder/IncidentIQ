import { stages, type Priority } from "../domain.ts";
import { Service, Incident } from "./models.ts";

export async function seedDemo(accountId: string) {
  if (await Service.exists({ accountId })) return;
  const services = await Service.insertMany(
    [
      "Checkout API",
      "Payments",
      "Search",
      "Notifications",
      "Identity",
      "Web storefront",
    ].map((name) => ({ name, accountId })),
  );
  const samples: [string, Priority, string, number[], number, string[]][] = [
    [
      "Card authorizations timing out",
      "P0",
      "Maya Rao",
      [0, 1],
      18,
      [
        "Some checkout requests are timing out.",
        "Checking gateway response times.",
      ],
    ],
    [
      "Delayed confirmation emails",
      "P2",
      "Dev Shah",
      [3],
      56,
      [
        "Email delivery is delayed.",
        "Inspected worker metrics.",
        "A backlog formed in the outbound queue.",
      ],
    ],
    [
      "Search results loading slowly",
      "P1",
      "Anika Roy",
      [2],
      113,
      [
        "Slow queries reported.",
        "Checked index usage.",
        "Cache misses after deployment.",
        "Cache warmed. Watching latency.",
      ],
    ],
  ];
  const closed = [
    "Login callback failures",
    "Missing product images",
    "Slow order history",
    "Webhook retries",
    "Stale search index",
    "Login email delayed",
    "Checkout errors",
  ];
  closed.forEach((title, i) =>
    samples.push([
      title,
      "P2",
      "Dev Shah",
      [i % services.length],
      (i + 1) * 1440,
      [
        "Reported by support.",
        "Reviewed logs.",
        "Traced to a recent change.",
        "Rolled back.",
        "Verified recovery.",
      ],
    ]),
  );
  await Incident.insertMany(
    samples.map(([title, severity, owner, ids, minutes, notes], i) => {
      const createdAt = new Date(Date.now() - minutes * 60000);
      const timeline = notes.map((note, n) => ({
        note,
        at: new Date(createdAt.getTime() + n * (i + 3) * 60000),
        status: stages[n],
      }));
      return {
        accountId,
        title,
        severity,
        owner,
        services: ids.map((j) => services[j]!._id),
        createdAt,
        timeline,
        status: timeline.at(-1)!.status,
        resolvedAt:
          notes.length === stages.length ? timeline.at(-1)!.at : undefined,
      };
    }),
  );
}
