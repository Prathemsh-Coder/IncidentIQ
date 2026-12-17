export async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  if (response.status === 401 && !path.startsWith("auth/"))
    window.dispatchEvent(new Event("session-ended"));
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new Error(
      "API unavailable. Wait for MongoDB to start, then refresh.",
    );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
export const dateTime = (at: string) =>
  new Date(at).toLocaleString("en-GB", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
export const names = (
  ids: string[],
  services: { _id: string; name: string }[],
) =>
  services
    .filter((s) => ids.includes(s._id))
    .map((s) => s.name)
    .join(", ");
