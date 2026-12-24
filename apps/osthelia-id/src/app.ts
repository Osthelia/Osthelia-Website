import { setTimeout as sleep } from "node:timers/promises";
import type { HttpBindings } from "@hono/node-server";
import { oauthProviderAuthServerMetadata, oauthProviderOpenIdConfigMetadata } from "@better-auth/oauth-provider";
import { type ApiError, ErrorCode } from "@osthelia/id-contract";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { allowedHosts, type AuthConfig, createAuth, protocolOf } from "./auth/auth.ts";
import { sessionHostCheck, sessionSiteOf } from "./auth/session-site.ts";
import { healthCheck } from "./health.ts";
import { internalApi } from "./internal.ts";
import { onError } from "./log.ts";
import { cronRoute } from "./housekeeping/cron-route.ts";
import { createMetrics } from "./metrics/metrics.ts";
import { forwardedClient, isListed, proxyList, requestHost } from "./host.ts";

// Missing when the app is called without a Node server, as in tests.
type Env = { Bindings: Partial<HttpBindings> };

const error = (code: ErrorCode, message: string): ApiError => ({ code, message });

/** Renew by hand, about a year ahead, before this date passes. */
export const securityTxtExpires = "2027-12-15T00:00:00.000Z";

/**
 * The largest request body accepted. JSON takes far more memory once parsed, so without a limit one request of a few
 * megabytes exhausts the server's heap. The largest real requests, a site's settings or an organization, stay well below.
 */
export const maxBodyBytes = 256 * 1024;
/** The picture upload alone takes more: one picture, in base64. */
export const maxPictureBodyBytes = 1536 * 1024;

/** Routes that take an email address, and the username sign-in, answer no sooner than this. */
export const minimumResponseMs = 400;
const emailRoutes = ["/o-id/sign-in/email", "/o-id/sign-in/username", "/o-id/sign-up/email", "/o-id/request-password-reset", "/o-id/change-email"];

// Organizations are created and edited by the sites, through the internal API. Roles, teams and the active
// organization aren't used: sites own their roles and permissions.
const blockedOrganizationRoutes = [
  "create",
  "update",
  "delete",
  "set-active",
  "create-team",
  "update-team",
  "remove-team",
  "list-teams",
  "set-active-team",
  "list-user-teams",
  "list-team-members",
  "add-team-member",
  "remove-team-member",
  "create-role",
  "update-role",
  "delete-role",
  "list-roles",
  "get-role",
].map((route) => `/o-id/organization/${route}`);

export function createApp(config: AuthConfig) {
  const auth = createAuth(config);
  const hosts = new Set(allowedHosts(config));
  const protocol = protocolOf(config.centralUrl);
  const proxies = proxyList(config.trustedProxies);
  const centralHost = config.centralUrl.host;

  const limitBody = bodyLimit({ maxSize: maxBodyBytes });

  const limitPictureBody = bodyLimit({ maxSize: maxPictureBodyBytes });

  const app = new Hono<Env>();
  app.onError(onError);
  const metrics = createMetrics();
  app.use("*", metrics.middleware);
  app.use("*", metrics.countErrors);

  // Apply nosniff to all public responses, including Better Auth routes.
  app.use("*", async (c, next) => {
    await next();
    c.res.headers.set("x-content-type-options", "nosniff");
  });
  app.use("*", (c, next) => (c.req.path === "/o-id/profile/picture" ? limitPictureBody : limitBody)(c, next));

  // Trust only configured proxies and pass a single client IP to Better Auth.
  app.use("*", async (c, next) => {
    const peer = c.env?.incoming?.socket.remoteAddress;
    const headers = new Headers(c.req.raw.headers);
    if (isListed(proxies, peer)) {
      // A missing client IP would pool all clients under one rate limit.
      const forwarded = ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto"].some((name) => headers.has(name));
      const client = forwarded ? forwardedClient(proxies, headers.get("x-forwarded-for")) : peer;
      if (!client) return c.json(error(ErrorCode.MISSING_CLIENT_ADDRESS, "The proxy did not send the client's address"), 400);
      headers.set("x-forwarded-for", client);
    } else {
      headers.delete("x-forwarded-host");
      headers.delete("x-forwarded-proto");
      headers.delete("x-forwarded-for");
      if (peer) headers.set("x-forwarded-for", peer);
    }
    c.req.raw = new Request(c.req.raw, { headers });
    await next();
  });

  // Host checks use the sanitized headers above.
  // Better Auth lets unknown hosts through to the fallback base URL.
  app.use("/o-id/*", async (c, next) => {
    if (!hosts.has(requestHost(c.req.raw))) return c.json(error(ErrorCode.UNKNOWN_HOST, "Unknown host"), 400);
    await next();
  });
  app.use(
    "/o-id/*",
    sessionHostCheck(config.db, async () => (await auth.$context).authCookies.sessionToken.name, sessionSiteOf(config.sites, config.centralUrl)),
  );

  // The issuer answers on the central host only.
  for (const path of ["/o-id/oauth2/*", "/o-id/admin/*"]) {
    app.use(path, async (c, next) => (requestHost(c.req.raw) === centralHost ? next() : c.notFound()));
  }

  // Better Auth trusts all registered origins across sites. Restrict browser writes to this site's origin.
  // Better Auth handles requests without Origin or Referer.
  app.use("/o-id/*", async (c, next) => {
    if (c.req.method === "GET" || c.req.method === "HEAD") return next();
    const origin = c.req.header("origin") ?? originOf(c.req.header("referer"));
    if (origin !== undefined && origin !== `${protocol}://${requestHost(c.req.raw)}`) {
      return c.json(error(ErrorCode.INVALID_ORIGIN, "Requests must come from this site"), 403);
    }
    await next();
  });

  // For the footer of the login pages: `{}` when no links are configured.
  app.get("/o-id/legal.json", (c) => (requestHost(c.req.raw) === centralHost ? c.json(config.legalLinks ?? {}) : c.notFound()));

  app.on(["GET", "POST"], blockedOrganizationRoutes, (c) => c.notFound());

  // Reduce timing differences between known and unknown addresses.
  app.on("POST", emailRoutes, async (_c, next) => {
    const floor = sleep(minimumResponseMs);
    await next();
    await floor;
  });

  // Public health checks expose only database availability.
  app.get("/health", healthCheck(config.db));

  // Discovery sits at the issuer's root, outside /o-id, so it is served here.
  const discovery = {
    "/.well-known/openid-configuration": oauthProviderOpenIdConfigMetadata(auth),
    "/.well-known/oauth-authorization-server": oauthProviderAuthServerMetadata(auth),
  };
  for (const [path, handler] of Object.entries(discovery)) {
    app.get(path, (c) => (requestHost(c.req.raw) === centralHost ? handler(c.req.raw) : c.notFound()));
  }

  const securityTxt = [
    "Contact: mailto:contact@gc-stats.app",
    `Expires: ${securityTxtExpires}`,
    "Preferred-Languages: en",
    `Canonical: ${config.centralUrl.origin}/.well-known/security.txt`,
    "",
  ].join("\n");
  app.get("/.well-known/security.txt", (c) => (requestHost(c.req.raw) === centralHost ? c.text(securityTxt) : c.notFound()));

  app.on(["GET", "POST"], "/o-id/*", async (c) => {
    const response = await auth.handler(c.req.raw);
    // Better Auth answers a rate limit without a code.
    if (response.status !== 429) return response;
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    return Response.json(error(ErrorCode.RATE_LIMITED, "Too many requests"), { status: 429, headers });
  });

  // Cluster-only routes. Cron uses a separate bearer secret.
  const internal = new Hono<Env>()
    .onError(onError)
    .use("/internal/*", limitBody)
    .post("/internal/cron", cronRoute(config.db, config.cronSecret))
    .get("/metrics", (c) => c.body(metrics.render(), 200, { "content-type": "text/plain; version=0.0.4; charset=utf-8" }))
    .route("/internal", internalApi(config.db, auth, config.centralUrl.origin, config.sessionUpgradeUntil))
    .route("/", app);
  return { app, internal, auth };
}

function originOf(url: string | undefined) {
  if (url === undefined) return undefined;
  try {
    return new URL(url).origin;
  } catch {
    return "null";
  }
}
