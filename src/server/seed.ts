import { stages, type Priority } from "../domain.ts";
import { Service, Incident } from "./models.ts";
import { createHash } from "node:crypto";
import { Types } from "mongoose";

export async function seedDemo(accountId: string) {
  // Stable per-account IDs make retries safe even after a partial batch write.
  const sampleId = (key: string) =>
    new Types.ObjectId(
      createHash("sha256")
        .update(accountId + ":" + key)
        .digest("hex")
        .slice(0, 24),
    );
  const services = [
    "Checkout API",
    "Payments",
    "Search",
    "Notifications",
    "Identity",
    "Web storefront",
  ].map((name, i) => ({ _id: sampleId("service:" + i), name, accountId }));
  await Service.bulkWrite(
    services.map((service) => ({
      updateOne: {
        filter: { _id: service._id, accountId },
        update: { $setOnInsert: service },
        upsert: true,
      },
    })),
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
  const incidents = samples.map(
    ([title, severity, owner, ids, minutes, notes], i) => {
      const createdAt = new Date(Date.now() - minutes * 60000);
      const timeline = notes.map((note, n) => ({
        note,
        at: new Date(createdAt.getTime() + n * (i + 3) * 60000),
        status: stages[n],
      }));
      return {
        _id: sampleId("incident:" + i),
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
    },
  );
  await Incident.bulkWrite(
    incidents.map((incident) => ({
      updateOne: {
        filter: { _id: incident._id, accountId },
        update: { $setOnInsert: incident },
        upsert: true,
      },
    })),
  );
}
