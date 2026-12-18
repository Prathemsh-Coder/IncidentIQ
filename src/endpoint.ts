export const endpointHint =
  "Use a public HTTPS URL without credentials, custom ports, query strings or fragments.";

// Shared syntax checks. Only the server can verify the destination address.
export function normalizeEndpoint(input: string): string | undefined {
  const value = input.trim();
  if (
    value.length > 2048 ||
    !/^https:\/\/[^/]/i.test(value) ||
    /[\\?#\s\u0000-\u001f]/.test(value)
  )
    return;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return;
  }
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.href.length > 2048
  )
    return;
  const labels = url.hostname.split(".");
  if (
    labels.length < 2 ||
    url.hostname.length > 253 ||
    labels.some(
      (label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
    ) ||
    /^(?:\d+|localhost|local|invalid|internal|home|lan|onion|test)$/.test(
      labels.at(-1)!,
    )
  )
    return;
  return url.href;
}
