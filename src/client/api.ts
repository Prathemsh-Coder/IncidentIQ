export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export async function query<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
) {
  let response: Response;
  try {
    response = await fetch("/api/" + path, {
      signal,
      ...(body === undefined
        ? {}
        : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ApiError(
      "Cannot reach the server. Check your connection and retry.",
      0,
    );
  }
  if (response.status === 401 && !path.startsWith("auth/"))
    window.dispatchEvent(new Event("session-ended"));
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new ApiError(
      "The API is unavailable. Please retry shortly.",
      response.status,
    );
  const data = await response.json();
  if (!response.ok)
    throw new ApiError(
      data.error || "Request failed.",
      response.status,
      data.code,
    );
  return { data: data as T, next: response.headers.get("X-Next-Cursor") };
}
export async function request<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return (await query<T>(path, body, signal)).data;
}
export const dateTime = (at: string) =>
  new Date(at).toLocaleString("en-GB", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
