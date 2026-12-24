// The login pages of Osthelia ID (apps/central) are built into public/ as static files and
// served here under a strict policy. Their API, /o-id, is a server of its own: src/proxy.ts forwards to it.

/** Own scripts and styles only, nothing inline, no framing, requests to this origin only. */
export const pagesPolicy = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

// Keep in step with the matcher in src/proxy.ts, which has to be a literal.
export const pages = ["login", "consent", "passkey", "error", "register", "reset-password", "verify-email"];

const pageHeaders = [
  { key: "Content-Security-Policy", value: pagesPolicy },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Cache-Control", value: "no-cache" },
];

/** After the headers for every page, so these win. */
export const headers = [...pages, "assets"].map((name) => ({ source: `/${name}/:path*`, headers: pageHeaders }));

export const rewrites = pages.map((name) => ({ source: `/${name}`, destination: `/${name}/index.html` }));

/** Better Auth sends errors that have no page of their own to the home page. */
export const redirects = [{ source: "/", has: [{ type: "query", key: "error" }], destination: "/error", permanent: false }];
