export type Result<T> = { data: T } | { error: string; code?: string };

interface Options {
  method?: "GET" | "POST";
  body?: unknown;
  query?: Record<string, string | number | undefined>;
}

/** Calls the Osthelia ID API of this host with the admin's own session. Never throws. */
export async function call<T>(path: string, { method = "POST", body, query }: Options = {}): Promise<Result<T>> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) if (value !== undefined && value !== "") search.set(key, String(value));
  const url = `/o-id${path}${search.size ? `?${search}` : ""}`;
  try {
    const response = await fetch(url, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data: unknown = await response.json().catch(() => null);
    if (response.ok) return { data: data as T };
    const failure = (data ?? {}) as { message?: string; error_description?: string; code?: string };
    return { error: failure.message ?? failure.error_description ?? "Something went wrong. Try again.", code: failure.code };
  } catch {
    return { error: "Could not reach Osthelia ID. Check your connection and try again." };
  }
}

export const isError = <T>(result: Result<T>): result is { error: string; code?: string } => "error" in result;

/** One entry per line, empty lines dropped. */
export const lines = (value: string): string[] =>
  value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
