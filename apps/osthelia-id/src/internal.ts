import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { type ApiError, ErrorCode, type SessionResponse, type SessionUpgradeResponse, type IssuerKeys } from "@osthelia/id-contract";
import { makeSignature } from "better-auth/crypto";
import { and, eq, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import type { Auth } from "./auth/auth.ts";
import type { Db } from "./db/index.ts";
import { discordRoutes } from "./discord/internal.ts";
import { groupSlugs } from "./auth/groups.ts";
import * as z from "zod";
import { accountActivity, site, user, userSite } from "./db/schema/index.ts";
import { organizationApi } from "./organizations/internal.ts";
import { revokeSessions } from "./profile/account-api.ts";
import { bulkProfileLookup } from "./profile/internal.ts";
import { profileQuery, toProfile } from "./profile/profiles.ts";

function signedToken(cookie: string | undefined, secret: string) {
  if (!cookie) return null;
  const separator = cookie.lastIndexOf(".");
  if (separator <= 0) return null;
  const token = cookie.slice(0, separator);
  const signature = Buffer.from(cookie.slice(separator + 1));
  const expected = Buffer.from(createHmac("sha256", secret).update(token).digest("base64"));
  return signature.length === expected.length && timingSafeEqual(signature, expected) ? token : null;
}

// Check the current key and session and record the visit in one round trip. Only sessions created on the
// caller's own host count. An authorized caller still gets a row when the session is absent.
const checkSession = `
  WITH caller AS (
    SELECT id, 'sessions:read' = ANY(service_scopes) AS allowed
    FROM site WHERE service_key_hash = $1
  ), active AS (
    SELECT s.id, s.user_id, s.expires_at, caller.id AS site_id
    FROM session s CROSS JOIN caller
    WHERE caller.allowed AND s.token = $2 AND s.site_id = caller.id AND s.expires_at > now() AT TIME ZONE 'UTC'
  ), visit AS (
    INSERT INTO user_site (user_id, site_id)
    SELECT user_id, site_id FROM active
    ON CONFLICT (user_id, site_id) DO UPDATE
    SET last_seen_at = greatest(user_site.last_seen_at, excluded.last_seen_at)
  )
  SELECT allowed, active.id, user_id, expires_at AT TIME ZONE 'UTC' AS expires_at FROM caller LEFT JOIN active ON true
`;

const invalidKey: ApiError = { code: ErrorCode.INVALID_SERVICE_KEY, message: "Invalid service key" };
const userId = z.guid().transform((id) => id.toLowerCase());
const missingScope = (scope: string): ApiError => ({ code: ErrorCode.MISSING_SCOPE, message: `The service key needs ${scope}` });

export function internalApi(db: Db, auth: Auth, issuer: string, sessionUpgradeUntil?: Date) {
  const api = new Hono<{ Variables: { keyHash: string } }>();
  const profile = profileQuery(db, eq(user.id, sql.placeholder("id"))).prepare("session_profile");
  api.use("*", async (c, next) => {
    c.header("cache-control", "private, no-store");
    c.header("x-content-type-options", "nosniff");
    const key = /^Bearer ([!-~]{1,512})$/i.exec(c.req.header("authorization") ?? "")?.[1];
    if (!key) return c.json(invalidKey, 401);
    c.set("keyHash", createHash("sha256").update(key).digest("hex"));
    await next();
  });

  // Checks that the key belongs to a site and that the site may use the scope.
  const scoped =
    (scope: string): MiddlewareHandler =>
    async (c, next) => {
      const [caller] = await db
        .select({ scopes: site.serviceScopes })
        .from(site)
        .where(eq(site.serviceKeyHash, c.get("keyHash")));
      if (!caller) return c.json(invalidKey, 401);
      if (!caller.scopes.includes(scope)) return c.json(missingScope(scope), 403);
      await next();
    };

  api.post("/profiles", scoped("profiles:read"), bulkProfileLookup(db));

  // The issuer's public keys, for sites that check Osthelia ID access tokens for their own APIs. Any site's key.
  api.get("/jwks", async (c) => {
    const [caller] = await db
      .select({ id: site.id })
      .from(site)
      .where(eq(site.serviceKeyHash, c.get("keyHash")));
    if (!caller) return c.json(invalidKey, 401);
    const { keys } = await auth.api.getJwks();
    return c.json({ issuer, keys } satisfies IssuerKeys);
  });
  const discord = discordRoutes(db, auth);
  api.get("/users/:id/discord", scoped("discord:read"), discord.membership);
  api.get("/users/:id/discord/guilds", scoped("discord:read"), discord.guilds);
  // A site only learns the groups named after it: "<slug>:...".
  api.get("/users/:id/groups", scoped("groups:read"), async (c) => {
    const id = userId.safeParse(c.req.param("id"));
    const [caller] = await db
      .select({ slug: site.slug })
      .from(site)
      .where(eq(site.serviceKeyHash, c.get("keyHash")));
    if (!caller) return c.json(invalidKey, 401);
    const groups = id.success ? await groupSlugs(db, id.data) : [];
    return c.json({ groups: groups.filter((slug) => slug.startsWith(`${caller.slug}:`)) });
  });
  api.route("/organizations", organizationApi(db, auth, scoped));

  // "Sign out everywhere" from a site's own admin panel. A site may only do this for users who have used it.
  api.post("/users/:id/revoke-sessions", scoped("sessions:revoke"), async (c) => {
    const id = userId.safeParse(c.req.param("id"));
    const revoked =
      id.success &&
      (await db.transaction(async (tx) => {
        // The calling site, through its key, and only if the user has used it.
        const [seen] = await tx
          .select({ userId: user.id, siteId: site.id })
          .from(user)
          .innerJoin(userSite, eq(userSite.userId, user.id))
          .innerJoin(site, and(eq(site.id, userSite.siteId), eq(site.serviceKeyHash, c.get("keyHash"))))
          .where(eq(user.id, id.data))
          .for("update", { of: user });
        if (!seen) return false;
        await tx.insert(accountActivity).values({ type: "admin.user.sessions_revoked", userId: seen.userId, actorUserId: null, siteId: seen.siteId });
        await revokeSessions(tx, seen.userId);
        return true;
      }));
    if (!revoked) return c.json({ code: ErrorCode.USER_NOT_FOUND, message: "User not found" } satisfies ApiError, 404);
    return c.json({ success: true });
  });

  // While a site moves to Osthelia ID, it exchanges a valid login cookie of its own for a session, so its users stay
  // signed in. The site checks its cookie; this only trusts the site's key, and only for users who have used the site.
  // Outside the configured window the route doesn't exist.
  const upgradeBody = z.object({ user_id: userId });
  api.post(
    "/session-upgrade",
    async (c, next) => {
      if (!sessionUpgradeUntil || Date.now() >= sessionUpgradeUntil.getTime())
        return c.json({ code: ErrorCode.NOT_FOUND, message: "Not found" } satisfies ApiError, 404);
      await next();
    },
    scoped("sessions:upgrade"),
    async (c) => {
      const body = upgradeBody.safeParse(await c.req.json().catch(() => null));
      const [seen] = body.success
        ? await db
            .select({ userId: user.id, siteId: site.id })
            .from(user)
            .innerJoin(userSite, eq(userSite.userId, user.id))
            .innerJoin(site, and(eq(site.id, userSite.siteId), eq(site.serviceKeyHash, c.get("keyHash"))))
            .where(eq(user.id, body.data.user_id))
        : [];
      if (!seen) return c.json({ code: ErrorCode.USER_NOT_FOUND, message: "User not found" } satisfies ApiError, 404);
      const ctx = await auth.$context;
      // Created outside a request, so the session keeps the calling site's ID: it only works on that site's host.
      // Dated past the fresh age: an old cookie is no recent sign-in.
      const createdAt = new Date(Date.now() - ctx.sessionConfig.freshAge * 1000);
      const created = await ctx.internalAdapter.createSession(seen.userId, false, { siteId: seen.siteId, createdAt });
      await db.insert(accountActivity).values({ type: "session.upgraded", userId: seen.userId, actorUserId: null, siteId: seen.siteId });
      const value = `${created.token}.${await makeSignature(created.token, ctx.secret)}`;
      return c.json({
        cookie: { name: ctx.authCookies.sessionToken.name, value, expires_at: created.expiresAt.toISOString() },
      } satisfies SessionUpgradeResponse);
    },
  );

  api.get("/session", async (c) => {
    const ctx = await auth.$context;
    const token = signedToken(getCookie(c, ctx.authCookies.sessionToken.name), ctx.secret);
    const {
      rows: [row],
    } = await db.$client.query<{ allowed: boolean; id: string | null; user_id: string | null; expires_at: Date | null }>({
      name: "check_session",
      text: checkSession,
      values: [c.get("keyHash"), token],
    });
    if (!row) return c.json(invalidKey, 401);
    if (!row.allowed) return c.json(missingScope("sessions:read"), 403);
    if (!row.id || !row.user_id || !row.expires_at) return c.json(null);
    const [record] = await profile.execute({ id: row.user_id });
    if (!record) return c.json(null);
    return c.json({ user: toProfile(record), session: { id: row.id, expires_at: row.expires_at.toISOString() } } satisfies SessionResponse);
  });
  return api;
}
