import { NextResponse, type NextRequest } from "next/server";

const FORWARDED_FILES = new Set(["/.well-known/openid-configuration", "/.well-known/oauth-authorization-server", "/.well-known/security.txt"]);

/** The API of Osthelia ID, and the addresses that must sit at the root of its host. */
export const isOstheliaIdPath = (path: string) => path === "/o-id" || path.startsWith("/o-id/") || FORWARDED_FILES.has(path);

/**
 * Forwards a request to Osthelia ID, keeping the browser's host in X-Forwarded-Host. The address is read at runtime,
 * unlike `rewrites` in the Next config, so one image works in every environment.
 */
export function forwardToOstheliaId({ headers: incoming, nextUrl: { pathname, search } }: NextRequest) {
  const base = process.env.OSTHELIA_ID_INTERNAL_URL;
  if (!base) return NextResponse.json({ message: "Osthelia ID is not configured" }, { status: 503 });
  const headers = new Headers(incoming);
  // Development has no ingress to send the client's address, which Osthelia ID requires.
  if (process.env.NODE_ENV === "development" && !headers.has("x-forwarded-for")) headers.set("x-forwarded-for", "127.0.0.1");
  return NextResponse.rewrite(new URL(`${pathname}${search}`, base), { request: { headers } });
}
