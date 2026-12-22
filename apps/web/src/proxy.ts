// i18n routing middleware (Next.js 16 renamed the "middleware" file convention to "proxy").
// Matches every route except API, internal Next.js assets, files with an extension and the static pages of Osthelia ID
// (`pages` in osthelia-id.mjs). The API of Osthelia ID is forwarded to its own server.
import createMiddleware from "next-intl/middleware";
import type { NextFetchEvent, NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { recordVisit } from "./lib/carbon/count-visits";
import { forwardToOstheliaId, isOstheliaIdPath } from "./lib/osthelia-id";

const intlMiddleware = createMiddleware(routing);

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  if (isOstheliaIdPath(request.nextUrl.pathname)) return forwardToOstheliaId(request);
  // Runs after the response, a visit never slows a page down.
  if (request.method === "GET") event.waitUntil(recordVisit(request.headers));
  return intlMiddleware(request);
}

export const config = {
  matcher: [
    "/((?!api|_next|(?:admin|login|consent|passkey|error)(?:/|$)|.*\\..*).*)",
    "/o-id/:path*",
    "/.well-known/openid-configuration",
    "/.well-known/oauth-authorization-server",
    "/.well-known/security.txt",
  ],
};
