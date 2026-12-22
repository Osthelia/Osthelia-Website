import { serveStatic } from "@hono/node-server/serve-static";
import type { Context, MiddlewareHandler } from "hono";

/** Own scripts and styles only, nothing inline, no framing, requests to this origin only. */
export const centralPagesPolicy = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

/** The links to the Osthelia site's terms and privacy policy, shown on every page. */
export interface LegalLinks {
  terms: string;
  privacy: string;
}

/** Both URLs or neither, like the credentials of a social login. Throws on one alone or on anything but an http(s) URL. */
export function parseLegalLinks(terms: string | undefined, privacy: string | undefined): LegalLinks | undefined {
  if (!terms && !privacy) return undefined;
  if (!terms || !privacy) throw new Error("OSTHELIA_TERMS_URL and OSTHELIA_PRIVACY_URL must be set together");
  const checks: [string, string][] = [
    ["OSTHELIA_TERMS_URL", terms],
    ["OSTHELIA_PRIVACY_URL", privacy],
  ];
  for (const [name, value] of checks) {
    if (!URL.canParse(value) || !/^https?:$/.test(new URL(value).protocol)) throw new Error(`${name} must be an http(s) URL`);
  }
  return { terms, privacy };
}

const pageHeaders = (headers: Headers) => {
  headers.set("Content-Security-Policy", centralPagesPolicy);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "same-origin");
  headers.set("Cache-Control", "no-cache");
};

/**
/**
 * Serves static pages from `directory`, on the central host only: `isCentral` decides per request, and every other
 * host falls through to the routes after it. With a `prefix` such as `/admin`, the pages live under that path.
 * `/legal.json` answers with `legalLinks`, or `{}` when none are configured, so the pages (which can't have them
 * written in) can show them.
 */
export function centralPages(
  directory: string,
  isCentral: (c: Context) => boolean,
  { prefix = "", legalLinks }: { prefix?: string; legalLinks?: LegalLinks } = {},
): MiddlewareHandler {
  const files = serveStatic({ root: directory, rewriteRequestPath: (path) => path.slice(prefix.length) || "/" });
  return async (c, next) => {
    if (!isCentral(c)) return next();
    if (prefix && c.req.path !== prefix && !c.req.path.startsWith(`${prefix}/`)) return next();
    if (!prefix && c.req.path === "/legal.json" && (c.req.method === "GET" || c.req.method === "HEAD")) {
      const response = c.json(legalLinks ?? {});
      pageHeaders(response.headers);
      return response;
    }
    let fellThrough = false;
    const response = await files(c, () => {
      fellThrough = true;
      return next();
    });
    // Only a file that was served gets the page headers; the API on the same host keeps its own.
    if (!fellThrough && response) pageHeaders(response.headers);
    return response;
  };
}
