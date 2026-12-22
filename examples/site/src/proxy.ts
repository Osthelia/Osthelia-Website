import { NextResponse, type NextRequest } from "next/server";

/** Development has no ingress to send the client's address, which Osthelia ID requires. */
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  if (process.env.NODE_ENV === "development" && !headers.has("x-forwarded-for")) headers.set("x-forwarded-for", "127.0.0.1");
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: "/o-id/:path*" };
