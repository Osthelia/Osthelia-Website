// Calls Osthelia ID from the server with the visitor's own session.
import { headers } from "next/headers";

export type IdentityResponse<T> = { ok: true; data: T } | { ok: false; status: number; code?: string; message?: string };

export async function identityRequest<T>(path: string, body?: unknown): Promise<IdentityResponse<T>> {
  const base = process.env.OSTHELIA_ID_INTERNAL_URL;
  const incoming = await headers();
  const host = incoming.get("x-forwarded-host") ?? incoming.get("host");
  if (!base || !host) return { ok: false, status: 503 };
  const development = process.env.NODE_ENV === "development";
  const protocol = incoming.get("x-forwarded-proto") ?? (development ? "http" : "https");
  // Development has no ingress to send the client's address, which Osthelia ID requires.
  const client = incoming.get("x-forwarded-for") ?? (development ? "127.0.0.1" : "");
  try {
    const response = await fetch(new URL(`/o-id${path}`, base), {
      method: body === undefined ? "GET" : "POST",
      cache: "no-store",
      headers: {
        cookie: incoming.get("cookie") ?? "",
        "user-agent": incoming.get("user-agent") ?? "",
        "x-forwarded-host": host,
        "x-forwarded-proto": protocol,
        "x-forwarded-for": client,
        ...(body !== undefined && { origin: `${protocol}://${host}`, "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // The OAuth client routes name their errors the OAuth way.
    const data = (await response.json().catch(() => null)) as T & { code?: string; message?: string; error?: string; error_description?: string };
    if (response.ok) return { ok: true, data };
    return { ok: false, status: response.status, code: data?.code ?? data?.error, message: data?.message ?? data?.error_description };
  } catch {
    return { ok: false, status: 503 };
  }
}
