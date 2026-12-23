import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const policy = (scripts: string) =>
  [
    `script-src ${scripts}`,
    // pdf.js wraps its worker in a blob when the assets come from another host (ASSET_PREFIX).
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    // The login is on this host: markup that slips into a page must not post a password elsewhere.
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

/**
 * For pages rendered per request: only scripts carrying this request's nonce run, and the scripts those load
 * (`strict-dynamic`). Next.js reads the nonce from the request's Content-Security-Policy header and puts it on its own
 * scripts while rendering. React needs eval in development only.
 */
export const noncePolicy = (nonce: string) => policy(`'nonce-${nonce}' 'strict-dynamic'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`);

/**
 * For prerendered pages, whose HTML cannot carry a nonce: only script files of this site (and of the asset host, if the
 * page uses one) run, and exactly the inline scripts the page was built with.
 */
export function hashPolicy(html: string) {
  const sources = new Set(["'self'"]);
  for (const [, attributes = "", code = ""] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)) {
    const src = attributes.match(/\ssrc="([^"]+)"/i)?.[1];
    if (!src) sources.add(`'sha256-${createHash("sha256").update(code).digest("base64")}'`);
    else if (/^https?:/.test(src)) sources.add(new URL(src).origin);
  }
  return policy([...sources].join(" "));
}

const buildDir = join(/* turbopackIgnore: true */ process.cwd(), ".next");
const prerendered = new Map<string, string | null>();
let routes: Set<string> | undefined;

/** The policy of a prerendered page by its internal path, such as /fr/team. Null for every other path. */
export function prerenderedPolicy(path: string) {
  if (process.env.NODE_ENV !== "production") return null;
  routes ??= new Set(Object.keys(JSON.parse(readFileSync(join(buildDir, "prerender-manifest.json"), "utf8")).routes));
  if (!routes.has(path)) return null;
  let result = prerendered.get(path);
  if (result === undefined) {
    const file = join(buildDir, "server/app", `${path}.html`);
    result = existsSync(file) ? hashPolicy(readFileSync(file, "utf8")) : null;
    prerendered.set(path, result);
  }
  return result;
}
