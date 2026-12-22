import type { MiddlewareHandler } from "hono";
import { inArray } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { session } from "../db/schema/index.ts";
import { requestHost } from "../host.ts";

/**
 * The site a session created on this host belongs to: the site's ID, or null for the central host. Throws for any
 * other host, which the app refuses before Better Auth sees it.
 */
export function sessionSiteOf(sites: { id: string; host: string }[], centralUrl: URL) {
  const byHost = new Map<string, string | null>(sites.map((site) => [site.host, site.id]));
  byHost.set(centralUrl.host, null);
  return (host: string) => {
    const siteId = byHost.get(host);
    if (siteId === undefined) throw new Error(`No site for host ${host}`);
    return siteId;
  };
}

// Read the way Better Auth reads cookies: trimmed name, unquoted and URL-decoded value.
function cookieValue(raw: string) {
  const value = raw.trim().replace(/^"(.*)"$/, "$1");
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * A session works only on the host it was created on, like its host-only cookie in the browser. Session cookies of
 * another host's sessions (a cookie leaked from a site, replayed elsewhere) are dropped from the request, so Better
 * Auth sees no session. Every session cookie is checked, in case the header carries more than one.
 */
export function sessionHostCheck(db: Db, cookieName: () => Promise<string>, siteOf: (host: string) => string | null): MiddlewareHandler {
  return async (c, next) => {
    const header = c.req.header("cookie");
    if (header) {
      const name = await cookieName();
      const pairs = header.split(";").map((pair) => {
        const separator = pair.indexOf("=");
        if (separator === -1 || pair.slice(0, separator).trim() !== name) return { pair };
        const signed = cookieValue(pair.slice(separator + 1));
        const dot = signed.lastIndexOf(".");
        return { pair, token: dot === -1 ? signed : signed.slice(0, dot) };
      });
      const tokens = pairs.flatMap(({ token }) => (token === undefined ? [] : [token]));
      if (tokens.length > 0) {
        const expected = siteOf(requestHost(c.req.raw));
        const rows = await db.select({ token: session.token, siteId: session.siteId }).from(session).where(inArray(session.token, tokens));
        const foreign = new Set(rows.filter((row) => row.siteId !== expected).map((row) => row.token));
        if (foreign.size > 0) {
          const headers = new Headers(c.req.raw.headers);
          const kept = pairs.filter(({ token }) => token === undefined || !foreign.has(token)).map(({ pair }) => pair);
          if (kept.some((pair) => pair.trim() !== "")) headers.set("cookie", kept.join(";"));
          else headers.delete("cookie");
          c.req.raw = new Request(c.req.raw, { headers });
        }
      }
    }
    await next();
  };
}
