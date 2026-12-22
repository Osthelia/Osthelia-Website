// i18n routing middleware (Next.js 16 renamed the "middleware" file convention to "proxy").
// Matches every route except API, internal Next.js assets and files with an extension.
import createMiddleware from "next-intl/middleware";
import type { NextFetchEvent, NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { recordVisit } from "./lib/carbon/count-visits";

const intlMiddleware = createMiddleware(routing);

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  // Runs after the response, a visit never slows a page down.
  if (request.method === "GET") event.waitUntil(recordVisit(request.headers));
  return intlMiddleware(request);
}

export const config = {
  matcher: ["/((?!api|_next|.*\\..*).*)"],
};
