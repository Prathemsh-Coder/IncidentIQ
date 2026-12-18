import dns from "node:dns/promises";
import ipaddr from "ipaddr.js";
import { z } from "zod";
import { endpointHint, normalizeEndpoint } from "../endpoint.ts";

export function publicIPv4(address: string) {
  // Azure's platform virtual IP is outside the usual private ranges.
  return (
    ipaddr.IPv4.isValid(address) &&
    address !== "168.63.129.16" &&
    ipaddr.parse(address).range() === "unicast"
  );
}

// Recheck DNS on every probe. Never connect using a second, unchecked lookup.
export async function destination(endpoint: string) {
  const normalized = normalizeEndpoint(endpoint);
  if (!normalized) throw new Error(endpointHint);
  const url = new URL(normalized);
  let timer: NodeJS.Timeout | undefined;
  try {
    const records = await Promise.race([
      dns.lookup(url.hostname, { family: 4, all: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("DNS timeout")), 4000);
      }),
    ]);
    if (
      !records.length ||
      !records.every((record) => publicIPv4(record.address))
    )
      throw new Error("Non-public destination");
    return { url, address: records[0]!.address };
  } finally {
    clearTimeout(timer);
  }
}

export const externalEndpoint = z.string().transform(async (input, ctx) => {
  const endpoint = normalizeEndpoint(input);
  if (endpoint) {
    try {
      return await destination(endpoint);
    } catch {
      ctx.addIssue({
        code: "custom",
        message:
          "The hostname must resolve to a public IPv4 address. Check the URL and try again.",
      });
    }
  } else ctx.addIssue({ code: "custom", message: endpointHint });
  return z.NEVER;
});
