import { createHash, randomUUID } from "node:crypto";
import { type AdminOAuthClient, type AdminSite, type AdminUser, centralSiteSlug, ErrorCode, type OstheliaAdmin } from "@osthelia/id-contract";
import { makeSignature } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { loadSites } from "../auth/auth.ts";
import type { Db } from "../db/index.ts";
import {
  account,
  accountActivity,
  oauthClient,
  organization,
  organizationClaim,
  ostheliaAdmin,
  passkey,
  rateLimit,
  session,
  site,
  twoFactor,
  user,
  userSite,
  verification,
  webhookDelivery,
} from "../db/schema/index.ts";
import type { Email } from "../email/send.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { ADMIN_FRESH_AGE_MS } from "@osthelia/id-contract";
import { grantOstheliaAdmin } from "./grant-admin.ts";

const siteHost = "gc-stats.test";
const centralHost = "auth.osthelia.test";
const secret = "test-only-secret-0123456789abcdef0123456789";

let db: Db;
let drop: () => Promise<void>;
let instance: ReturnType<typeof createApp>;
let siteId: string;
const sent: Email[] = [];

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  const [registered] = await db
    .insert(site)
    .values({
      host: siteHost,
      slug: "gc-stats",
      name: "GC Stats",
      homeUrl: `https://${siteHost}`,
      emailFrom: `no-reply@${siteHost}`,
      defaultLocale: "en",
      webhookUrl: `https://${siteHost}/webhook`,
      webhookSecret: "whsec_dGVzdA==",
      serviceKeyHash: "0".repeat(64),
      serviceScopes: ["sessions:read"],
    })
    .returning();
  siteId = registered!.id;
  // The central host sends its emails as the Osthelia site.
  await db.insert(site).values({
    host: "osthelia.test",
    slug: "osthelia",
    name: "Osthelia",
    homeUrl: "https://osthelia.test",
    pageUrls: { verifyEmail: "https://osthelia.test/verify-email" },
    emailFrom: "no-reply@osthelia.test",
    defaultLocale: "en",
  });
  instance = createApp({
    db,
    sites: await loadSites(db),
    centralUrl: new URL(`https://${centralHost}`),
    passkeyRpId: "osthelia.test",
    secret,
    trustedProxies: [],
    sendEmail: async (email) => {
      sent.push(email);
    },
  });
});

afterAll(() => drop?.());
beforeEach(async () => {
  await db.delete(rateLimit);
  await db.delete(accountActivity);
  await db.delete(webhookDelivery);
});

/** A user with a central session. The user has the factor the session was signed in with: 2FA or a passkey. */
async function createUser(authMethod: string | null, { admin = false, email = `${randomUUID()}@example.test` } = {}) {
  const id = randomUUID();
  const twoFactorEnabled = authMethod === "totp" || authMethod === "backup_code";
  await db.insert(user).values({ id, email, name: "Test", username: `u_${id.slice(0, 8)}`, emailVerified: true, twoFactorEnabled });
  if (authMethod === "passkey") await db.insert(passkey).values(testPasskey(id));
  if (admin) await db.insert(ostheliaAdmin).values({ userId: id });
  return { id, email, cookie: await sessionCookie(id, authMethod) };
}

const testPasskey = (userId: string) => ({
  id: randomUUID(),
  userId,
  publicKey: "test-public-key",
  credentialID: randomUUID(),
  counter: 0,
  deviceType: "singleDevice",
  backedUp: false,
});

/** A session on the central host, or on a site. */
async function sessionCookie(id: string, authMethod: string | null, sessionSite: string | null = null) {
  const ctx = await instance.auth.$context;
  const created = await ctx.internalAdapter.createSession(id, false, { authMethod, siteId: sessionSite });
  return `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(`${created.token}.${await makeSignature(created.token, secret)}`)}`;
}

function request(path: string, cookie?: string, body?: object, host = centralHost) {
  const headers = { origin: `https://${host}`, ...(cookie && { cookie }) };
  return instance.app.request(
    `https://${host}/o-id${path}`,
    body ? { method: "POST", body: JSON.stringify(body), headers: { ...headers, "content-type": "application/json" } } : { headers },
  );
}

const adminRoutes: [string, object?][] = [
  ["/admin/users?query=a"],
  ["/admin/users/reset-two-factor", { user_id: randomUUID() }],
  ["/admin/users/revoke-sessions", { user_id: randomUUID() }],
  ["/admin/users/delete", { user_id: randomUUID() }],
  ["/admin/users/change-email", { user_id: randomUUID(), email: "new@example.test" }],
  ["/admin/admins"],
  ["/admin/admins/add", { user_id: randomUUID() }],
  ["/admin/admins/remove", { user_id: randomUUID() }],
  ["/admin/sites"],
  ["/admin/sites/create", { host: "x.test" }],
  ["/admin/sites/update", { id: "x", update: { name: "x" } }],
  ["/admin/sites/rotate-service-key", { id: "x" }],
  ["/admin/sites/rotate-webhook-secret", { id: "x" }],
  ["/admin/oauth-clients"],
  ["/admin/oauth-clients/create", { redirect_uris: ["https://client.test/callback"] }],
  ["/admin/oauth-clients/update", { client_id: "x", update: { client_name: "x" } }],
  ["/admin/oauth-clients/delete", { client_id: "x" }],
  ["/admin/oauth-clients/rotate-secret", { client_id: "x" }],
  ["/admin/activity"],
];

describe("access", () => {
  it("rejects requests without a session, from non-admins and from admins without 2FA or a passkey", async () => {
    const member = await createUser("totp");
    const passwordAdmin = await createUser("password", { admin: true });
    const socialAdmin = await createUser("social", { admin: true });
    const unknownMethodAdmin = await createUser(null, { admin: true });
    for (const [path, body] of adminRoutes) {
      expect((await request(path, undefined, body)).status, path).toBe(401);
      const asMember = await request(path, member.cookie, body);
      expect(asMember.status, path).toBe(403);
      expect(await asMember.json(), path).toMatchObject({ code: ErrorCode.NOT_ADMIN });
      for (const admin of [passwordAdmin, socialAdmin, unknownMethodAdmin]) {
        const response = await request(path, admin.cookie, body);
        expect(response.status, path).toBe(403);
        expect(await response.json(), path).toMatchObject({ code: ErrorCode.TWO_FACTOR_REQUIRED });
      }
    }
    expect(await db.$count(accountActivity)).toBe(0);
  });

  it("is only served on the central host", async () => {
    const admin = await createUser("totp", { admin: true });
    for (const [path, body] of adminRoutes) expect((await request(path, admin.cookie, body, siteHost)).status, path).toBe(404);
  });

  it("refuses a strong admin session created on a site, sent over HTTP or in this process", async () => {
    const admin = await createUser("totp", { admin: true });
    const siteCookie = await sessionCookie(admin.id, "totp", siteId);
    const clients = await db.$count(oauthClient);
    for (const [path, body] of adminRoutes) {
      const response = await request(path, siteCookie, body);
      expect(response.status, path).toBe(401);
      expect(await response.json(), path).toMatchObject({ code: ErrorCode.UNAUTHORIZED });
    }
    expect((await request("/oauth2/create-client", siteCookie, { redirect_uris: ["https://client.test/callback"] })).status).toBe(401);
    // Direct calls skip the app's cookie check; the admin check and the client privileges refuse the session themselves.
    const headers = new Headers({ cookie: siteCookie, host: centralHost });
    await expect(instance.auth.api.adminSearchUsers({ headers, query: {} })).rejects.toMatchObject({ body: { code: ErrorCode.UNAUTHORIZED } });
    await expect(instance.auth.api.createOAuthClient({ headers, body: { redirect_uris: ["https://client.test/callback"] } })).rejects.toThrow();
    expect((await request("/admin/admins", admin.cookie)).status).toBe(200);
    expect(await db.$count(oauthClient)).toBe(clients);
  });

  it("stops accepting a strong session once the admin's 2FA is turned off or the last passkey removed", async () => {
    const createClient = (cookie: string) => request("/oauth2/create-client", cookie, { redirect_uris: ["https://client.test/callback"] });
    const clients = await db.$count(oauthClient);
    const totpAdmin = await createUser("totp", { admin: true });
    const passkeyAdmin = await createUser("passkey", { admin: true });
    expect((await request("/admin/admins", totpAdmin.cookie)).status).toBe(200);
    await db.update(user).set({ twoFactorEnabled: false }).where(eq(user.id, totpAdmin.id));
    for (const [path, body] of adminRoutes) {
      expect(await (await request(path, totpAdmin.cookie, body)).json(), path).toMatchObject({ code: ErrorCode.TWO_FACTOR_REQUIRED });
    }
    expect((await createClient(totpAdmin.cookie)).status).toBe(401);

    expect((await request("/admin/admins", passkeyAdmin.cookie)).status).toBe(200);
    await db.delete(passkey).where(eq(passkey.userId, passkeyAdmin.id));
    expect(await (await request("/admin/admins", passkeyAdmin.cookie)).json()).toMatchObject({ code: ErrorCode.TWO_FACTOR_REQUIRED });
    expect((await createClient(passkeyAdmin.cookie)).status).toBe(401);
    expect(await db.$count(oauthClient)).toBe(clients);
  });

  it("needs a sign-in within the last hour for changes, but not for reads", async () => {
    const admin = await createUser("passkey", { admin: true });
    const clients = await db.$count(oauthClient);
    const signedInAt = (ms: number) =>
      db
        .update(session)
        .set({ createdAt: new Date(Date.now() - ms) })
        .where(eq(session.userId, admin.id));
    await signedInAt(ADMIN_FRESH_AGE_MS + 60_000);
    for (const [path, body] of adminRoutes) {
      const response = await request(path, admin.cookie, body);
      if (body) {
        expect(response.status, path).toBe(403);
        expect(await response.json(), path).toMatchObject({ code: ErrorCode.SESSION_NOT_FRESH });
      } else expect(response.status, path).toBe(200);
    }
    const newClient = { redirect_uris: ["https://client.test/callback"] };
    expect(await (await request("/oauth2/create-client", admin.cookie, newClient)).json()).toMatchObject({ code: ErrorCode.SESSION_NOT_FRESH });
    expect((await request("/oauth2/get-clients", admin.cookie)).status).toBe(200);
    expect(await db.$count(oauthClient)).toBe(clients);
    expect(await db.$count(accountActivity)).toBe(0);

    await signedInAt(ADMIN_FRESH_AGE_MS - 60_000);
    expect((await request("/admin/admins/add", admin.cookie, { user_id: admin.id })).status).toBe(200);
    expect((await request("/oauth2/create-client", admin.cookie, newClient)).status).toBe(201);
  });

  it("checks the admin role on every request", async () => {
    const admin = await createUser("passkey", { admin: true });
    expect((await request("/admin/admins", admin.cookie)).status).toBe(200);
    await db.delete(ostheliaAdmin).where(eq(ostheliaAdmin.userId, admin.id));
    expect(await (await request("/admin/admins", admin.cookie)).json()).toMatchObject({ code: ErrorCode.NOT_ADMIN });
  });

  it("requires 2FA or a passkey for OAuth client management", async () => {
    const createClient = (cookie: string) => request("/oauth2/create-client", cookie, { redirect_uris: ["https://client.test/callback"] });
    expect((await createClient((await createUser("password", { admin: true })).cookie)).status).toBe(401);
    expect((await createClient((await createUser("backup_code", { admin: true })).cookie)).status).toBe(201);
    expect(await db.select().from(accountActivity)).toMatchObject([{ type: "admin.oauth_client.created", userId: null }]);
  });
});

describe("accounts", () => {
  it("searches by ID, email, username and name, and treats LIKE wildcards literally", async () => {
    const admin = await createUser("totp", { admin: true });
    const target = await createUser(null, { email: `findme_${randomUUID()}@example.test` });
    const search = async (query: string) => (await (await request(`/admin/users?query=${encodeURIComponent(query)}`, admin.cookie)).json()) as AdminUser[];

    expect(await search(target.id)).toEqual([expect.objectContaining({ id: target.id, osthelia_admin: false, two_factor_enabled: false })]);
    expect((await search("FINDME_")).map(({ id }) => id)).toEqual([target.id]);
    expect((await search(`u_${target.id.slice(0, 8)}`)).map(({ id }) => id)).toEqual([target.id]);
    expect(await search("%")).toEqual([]);
    expect((await search(admin.email))[0]).toMatchObject({ id: admin.id, osthelia_admin: true });
    expect(((await (await request("/admin/users?limit=1", admin.cookie)).json()) as AdminUser[]).length).toBe(1);
  });

  it("resets another user's 2FA, ends their sessions and logs it with the acting admin", async () => {
    const admin = await createUser("totp", { admin: true });
    const target = await createUser("totp");
    await sessionCookie(target.id, "password");
    await db.insert(twoFactor).values({ id: randomUUID(), userId: target.id, secret: "s", backupCodes: "b" });
    await db.insert(userSite).values({ userId: target.id, siteId });

    expect((await request("/admin/users/reset-two-factor", admin.cookie, { user_id: target.id })).status).toBe(200);
    expect(await db.$count(twoFactor, eq(twoFactor.userId, target.id))).toBe(0);
    expect((await db.select({ on: user.twoFactorEnabled }).from(user).where(eq(user.id, target.id)))[0]!.on).toBe(false);
    // A new factor must not make an old session count as signed in with 2FA again.
    expect(await db.$count(session, eq(session.userId, target.id))).toBe(0);
    expect(await (await request("/get-session", target.cookie)).json()).toBeNull();
    expect(await db.select().from(webhookDelivery)).toMatchObject([{ event: "sessions.revoked", payload: { data: { user_id: target.id } } }]);
    expect(await db.select().from(accountActivity)).toMatchObject([
      { type: "admin.user.two_factor_reset", userId: target.id, actorUserId: admin.id, siteId: null },
    ]);

    expect(await (await request("/admin/users/reset-two-factor", admin.cookie, { user_id: randomUUID() })).json()).toMatchObject({
      code: ErrorCode.USER_NOT_FOUND,
    });
    expect((await request("/admin/users/reset-two-factor", admin.cookie, {})).status).toBe(400);
  });

  it("revokes all of a user's sessions, tells their sites and logs it", async () => {
    const admin = await createUser("passkey", { admin: true });
    const target = await createUser("password");
    await sessionCookie(target.id, "social");
    await db.insert(userSite).values({ userId: target.id, siteId });

    expect((await request("/admin/users/revoke-sessions", admin.cookie, { user_id: target.id })).status).toBe(200);
    expect(await db.$count(session, eq(session.userId, target.id))).toBe(0);
    expect((await request("/get-session", target.cookie)).status).toBe(200);
    expect(await (await request("/get-session", target.cookie)).json()).toBeNull();
    expect(await db.select().from(webhookDelivery)).toMatchObject([{ event: "sessions.revoked", payload: { data: { user_id: target.id } } }]);
    expect(await db.select().from(accountActivity)).toMatchObject([{ type: "admin.user.sessions_revoked", userId: target.id, actorUserId: admin.id }]);
  });

  it("deletes an account, tells its sites and keeps the deleted ID in the log", async () => {
    const admin = await createUser("totp", { admin: true });
    const target = await createUser("password");
    await db.insert(userSite).values({ userId: target.id, siteId });

    expect((await request("/admin/users/delete", admin.cookie, { user_id: target.id })).status).toBe(200);
    expect(await db.$count(user, eq(user.id, target.id))).toBe(0);
    expect(await db.select().from(webhookDelivery)).toMatchObject([{ event: "user.deleted", payload: { data: { user_id: target.id } } }]);
    expect(await db.select().from(accountActivity)).toMatchObject([
      { type: "admin.user.deleted", userId: null, actorUserId: admin.id, metadata: { user_id: target.id } },
    ]);
  });
});

describe("account detail", () => {
  it("shows the account with its linked providers and sites, without any token", async () => {
    const admin = await createUser("totp", { admin: true });
    const target = await createUser("passkey");
    await db.insert(account).values({
      id: randomUUID(),
      accountId: "discord-123",
      providerId: "discord",
      userId: target.id,
      accessToken: "secret-access-token",
      providerUsername: "tester",
      updatedAt: new Date(),
    });
    await db.insert(userSite).values({ userId: target.id, siteId });

    const response = await request(`/admin/users/detail?user_id=${target.id}`, admin.cookie);
    const body = await response.text();
    expect(body).not.toContain("secret-access-token");
    expect(JSON.parse(body)).toMatchObject({
      id: target.id,
      osthelia_admin: false,
      passkey_count: 1,
      has_password: false,
      active_session_count: 1,
      linked_accounts: [{ provider: "discord", id: "discord-123", username: "tester" }],
      oauth_consents: [],
      groups: [],
      sites: [{ id: siteId, name: "GC Stats" }],
    });
    expect((await request(`/admin/users/detail?user_id=${randomUUID()}`, admin.cookie)).status).toBe(404);
    expect((await request(`/admin/users/detail?user_id=${target.id}`, target.cookie)).status).toBe(403);
  });
});

describe("account email", () => {
  it("changes the email unverified, sends the verification email to the new address and logs it", async () => {
    const admin = await createUser("totp", { admin: true });
    const target = await createUser("password");
    await db.insert(userSite).values({ userId: target.id, siteId });
    sent.length = 0;
    const email = `New-${randomUUID()}@Example.test`;

    expect((await request("/admin/users/change-email", admin.cookie, { user_id: target.id, email })).status).toBe(200);
    const [changed] = await db.select({ email: user.email, verified: user.emailVerified }).from(user).where(eq(user.id, target.id));
    expect(changed).toEqual({ email: email.toLowerCase(), verified: false });
    expect(sent).toEqual([expect.objectContaining({ to: email.toLowerCase(), from: "Osthelia <no-reply@osthelia.test>" })]);
    expect(sent[0]!.text).toContain("https://osthelia.test/verify-email?token=");
    expect(await db.select().from(webhookDelivery)).toMatchObject([
      { event: "user.updated", payload: { data: { user: { id: target.id, email: email.toLowerCase() } } } },
      { event: "sessions.revoked", payload: { data: { user_id: target.id } } },
    ]);
    expect(await db.select().from(accountActivity)).toMatchObject([{ type: "admin.user.email_changed", userId: target.id, actorUserId: admin.id }]);
  });

  it("ends the sessions and voids the reset links sent to the old address", async () => {
    const admin = await createUser("totp", { admin: true });
    const target = await createUser("password");
    await db.insert(verification).values({ id: randomUUID(), identifier: "reset-password:old", value: target.id, expiresAt: new Date(Date.now() + 60_000) });

    const changed = await request("/admin/users/change-email", admin.cookie, { user_id: target.id, email: `${randomUUID()}@example.test` });

    expect(changed.status).toBe(200);
    expect(await db.$count(session, eq(session.userId, target.id))).toBe(0);
    expect(await db.$count(verification, eq(verification.identifier, "reset-password:old"))).toBe(0);
  });

  it("rejects an email another account uses, a bad email and an unknown user", async () => {
    const admin = await createUser("totp", { admin: true });
    const target = await createUser("password");
    const other = await createUser(null);
    sent.length = 0;
    const taken = await request("/admin/users/change-email", admin.cookie, { user_id: target.id, email: other.email.toUpperCase() });
    expect(taken.status).toBe(422);
    expect(await taken.json()).toMatchObject({ code: ErrorCode.USER_ALREADY_EXISTS });
    expect((await request("/admin/users/change-email", admin.cookie, { user_id: target.id, email: "not an email" })).status).toBe(400);
    expect(await (await request("/admin/users/change-email", admin.cookie, { user_id: randomUUID(), email: "x@example.test" })).json()).toMatchObject({
      code: ErrorCode.USER_NOT_FOUND,
    });
    expect((await db.select({ email: user.email }).from(user).where(eq(user.id, target.id)))[0]!.email).toBe(target.email);
    expect(sent).toEqual([]);
    expect(await db.$count(accountActivity)).toBe(0);
  });
});

describe("optional admin 2FA for local development", () => {
  const config = async (centralUrl: string) => ({
    db,
    sites: await loadSites(db),
    centralUrl: new URL(centralUrl),
    passkeyRpId: new URL(centralUrl).hostname,
    optionalAdminTwoFactor: true,
    secret,
    trustedProxies: [],
    sendEmail: async () => {},
  });

  it("is refused on a public host", async () => {
    const options = await config(`https://${centralHost}`);
    expect(() => createApp(options)).toThrow("local development");
  });

  it("lets an admin without any factor in on localhost", async () => {
    const local = createApp(await config("http://localhost:3000"));
    const admin = await createUser(null, { admin: true });
    const headers = { cookie: admin.cookie, "x-forwarded-for": "203.0.113.1" };
    const response = await local.app.request("http://localhost:3000/o-id/admin/admins", { headers });
    expect(response.status).toBe(200);
  });
});

describe("sign-in factors", () => {
  it("needs a strong session before an enrolled admin's factors can change", async () => {
    const enrolled = await createUser("passkey", { admin: true });
    const weak = await sessionCookie(enrolled.id, "password");

    for (const [path, body] of [["/passkey/generate-register-options"], ["/passkey/delete-passkey", { id: "x" }]] as const) {
      const response = await request(path, weak, body);
      expect(response.status, path).toBe(403);
      expect(await response.json()).toMatchObject({ code: ErrorCode.TWO_FACTOR_REQUIRED });
    }
    expect((await request("/passkey/generate-register-options", enrolled.cookie)).status).toBe(200);
  });

  it("lets other accounts, and admins without a factor yet, add one", async () => {
    const member = await createUser("passkey");
    const admin = await createUser("password", { admin: true });

    expect((await request("/passkey/generate-register-options", await sessionCookie(member.id, "password"))).status).toBe(200);
    expect((await request("/passkey/generate-register-options", admin.cookie)).status).toBe(200);
  });
});

describe("admins", () => {
  it("adds, lists and removes admins, logging each change once", async () => {
    const admin = await createUser("totp", { admin: true });
    const target = await createUser("passkey");
    const unprotected = await createUser(null);
    expect(await (await request("/admin/admins/add", admin.cookie, { user_id: unprotected.id })).json()).toMatchObject({
      code: ErrorCode.ADMIN_TWO_FACTOR_REQUIRED,
    });

    expect((await request("/admin/admins/add", admin.cookie, { user_id: target.id })).status).toBe(200);
    expect((await request("/admin/admins/add", admin.cookie, { user_id: target.id })).status).toBe(200);
    const listed = (await (await request("/admin/admins", admin.cookie)).json()) as OstheliaAdmin[];
    expect(listed).toEqual(expect.arrayContaining([expect.objectContaining({ user_id: target.id, added_by: admin.id, email: target.email })]));

    expect((await request("/admin/admins/remove", admin.cookie, { user_id: target.id })).status).toBe(200);
    expect((await request("/admin/admins/remove", admin.cookie, { user_id: target.id })).status).toBe(200);
    expect(await db.$count(ostheliaAdmin, eq(ostheliaAdmin.userId, target.id))).toBe(0);
    expect(await db.select().from(accountActivity).orderBy(accountActivity.createdAt)).toMatchObject([
      { type: "admin.admin.added", userId: target.id, actorUserId: admin.id },
      { type: "admin.admin.removed", userId: target.id, actorUserId: admin.id },
    ]);
    expect(await (await request("/admin/admins/add", admin.cookie, { user_id: randomUUID() })).json()).toMatchObject({ code: ErrorCode.USER_NOT_FOUND });
  });

  it("grants the first admin from the script once, without an acting user", async () => {
    const target = await createUser("totp");
    await expect(grantOstheliaAdmin(db, (await createUser(null)).id)).rejects.toThrow("needs 2FA or a passkey");
    expect(await grantOstheliaAdmin(db, target.id)).toBe(true);
    expect(await grantOstheliaAdmin(db, target.id)).toBe(false);
    await expect(grantOstheliaAdmin(db, randomUUID())).rejects.toThrow("No user");
    expect(await db.$count(ostheliaAdmin, eq(ostheliaAdmin.userId, target.id))).toBe(1);
    expect(await db.select().from(accountActivity)).toMatchObject([{ type: "admin.admin.added", userId: target.id, actorUserId: null }]);
  });
});

describe("sites", () => {
  const newSite = {
    host: "new-site.test",
    slug: "new-site",
    name: "New site",
    home_url: "https://new-site.test",
    email_from: "no-reply@new-site.test",
    default_locale: "en",
    locales: ["en"],
    allowed_redirect_origins: ["https://new-site.test"],
  };

  it("lists sites without their secrets", async () => {
    const admin = await createUser("totp", { admin: true });
    const response = await request("/admin/sites", admin.cookie);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const text = await response.text();
    expect(text).not.toContain("whsec_");
    expect(text).not.toContain("0".repeat(64));
    expect(JSON.parse(text) as AdminSite[]).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: siteId, has_webhook_secret: true, has_service_key: true })]),
    );
  });

  it("keeps the central site's slug in place", async () => {
    const admin = await createUser("totp", { admin: true });
    const [central] = await db.select().from(site).where(eq(site.slug, centralSiteSlug));
    const other = (await (await request("/admin/sites/create", admin.cookie, { ...newSite, host: "third.test", slug: "third" })).json()) as AdminSite;
    for (const [id, slug] of [
      [central!.id, "renamed"],
      [other.id, centralSiteSlug],
    ] as const) {
      const response = await request("/admin/sites/update", admin.cookie, { id, update: { slug } });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
    }
    expect((await request("/admin/sites/update", admin.cookie, { id: central!.id, update: { slug: centralSiteSlug, name: "Central" } })).status).toBe(200);
    expect((await db.select().from(site).where(eq(site.id, central!.id)))[0]).toMatchObject({ slug: centralSiteSlug, name: "Central" });
  });

  it("creates and updates sites, rejects bad input and duplicates, and logs each change", async () => {
    const admin = await createUser("totp", { admin: true });
    const created = await request("/admin/sites/create", admin.cookie, newSite);
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as AdminSite;
    expect((await request("/admin/sites/create", admin.cookie, newSite)).status).toBe(400);
    expect((await request("/admin/sites/create", admin.cookie, { ...newSite, host: "other.test", slug: "other", webhook_secret: "x" })).status).toBe(400);
    expect((await request("/admin/sites/create", admin.cookie, { ...newSite, host: "other.test", slug: "other", home_url: "javascript:x" })).status).toBe(400);
    // Plain http only on this machine.
    for (const field of [{ webhook_url: "http://other.test/hook" }, { page_urls: { verifyEmail: "http://other.test/verify" } }]) {
      expect((await request("/admin/sites/create", admin.cookie, { ...newSite, host: "other.test", slug: "other", ...field })).status).toBe(400);
    }

    const updated = await request("/admin/sites/update", admin.cookie, { id, update: { name: "Renamed", webhook_url: "https://new-site.test/hook" } });
    expect(await updated.json()).toMatchObject({ id, name: "Renamed", webhook_url: "https://new-site.test/hook", has_webhook_secret: false });
    expect((await request("/admin/sites/update", admin.cookie, { id, update: {} })).status).toBe(400);
    // The slug can change, under the same rules as on create, and stays unique.
    const renamed = await request("/admin/sites/update", admin.cookie, { id, update: { slug: "renamed" } });
    expect(await renamed.json()).toMatchObject({ id, slug: "renamed" });
    expect((await request("/admin/sites/update", admin.cookie, { id, update: { slug: "Not Valid" } })).status).toBe(400);
    const other = await request("/admin/sites/create", admin.cookie, { ...newSite, host: "other.test", slug: "other" });
    const otherId = ((await other.json()) as AdminSite).id;
    const taken = await request("/admin/sites/update", admin.cookie, { id: otherId, update: { slug: "renamed" } });
    expect(taken.status).toBe(400);
    expect(await taken.json()).toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
    expect((await request("/admin/sites/update", admin.cookie, { id: randomUUID(), update: { name: "x" } })).status).toBe(404);

    expect(await db.select().from(accountActivity).orderBy(accountActivity.createdAt)).toMatchObject([
      { type: "admin.site.created", actorUserId: admin.id, metadata: { site_id: id } },
      { type: "admin.site.updated", actorUserId: admin.id, metadata: { site_id: id, fields: ["name", "webhook_url"] } },
      { type: "admin.site.updated", actorUserId: admin.id, metadata: { site_id: id, fields: ["slug"] } },
      { type: "admin.site.created", actorUserId: admin.id, metadata: { site_id: otherId } },
    ]);

    const local = {
      ...newSite,
      host: "local.localhost:3001",
      slug: "local",
      home_url: "http://local.localhost:3001",
      webhook_url: "http://127.0.0.1:3001/hook",
    };
    expect((await request("/admin/sites/create", admin.cookie, local)).status).toBe(201);
  });
});

describe("site secrets", () => {
  it("rotates the service key and the webhook secret, shows each once and logs it", async () => {
    const admin = await createUser("passkey", { admin: true });
    const [created] = await db
      .insert(site)
      .values({ host: "keys.test", slug: "keys", name: "Keys", homeUrl: "https://keys.test", emailFrom: "no-reply@keys.test", defaultLocale: "en" })
      .returning({ id: site.id });
    const id = created!.id;

    const keyResponse = await request("/admin/sites/rotate-service-key", admin.cookie, { id });
    expect(keyResponse.headers.get("cache-control")).toBe("private, no-store");
    const { service_key: key } = (await keyResponse.json()) as { service_key: string };
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    const secretResponse = await request("/admin/sites/rotate-webhook-secret", admin.cookie, { id });
    const { webhook_secret: webhookSecret } = (await secretResponse.json()) as { webhook_secret: string };
    expect(webhookSecret).toMatch(/^whsec_[A-Za-z0-9+/]{43}=$/);

    const [row] = await db.select().from(site).where(eq(site.id, id));
    expect(row).toMatchObject({ serviceKeyHash: createHash("sha256").update(key).digest("hex"), webhookSecret });
    expect(JSON.stringify(row)).not.toContain(key);
    expect((await request("/admin/sites/rotate-service-key", admin.cookie, { id: randomUUID() })).status).toBe(404);
    expect(await db.select().from(accountActivity).orderBy(accountActivity.createdAt)).toMatchObject([
      { type: "admin.site.service_key_rotated", actorUserId: admin.id, metadata: { site_id: id } },
      { type: "admin.site.webhook_secret_rotated", actorUserId: admin.id, metadata: { site_id: id } },
    ]);
  });
});

describe("OAuth clients", () => {
  it("lets any admin create, list, update, rotate and delete a client, and logs each change", async () => {
    const first = await createUser("totp", { admin: true });
    const second = await createUser("passkey", { admin: true });

    const created = await request("/admin/oauth-clients/create", first.cookie, {
      redirect_uris: ["https://client.test/callback"],
      client_name: "Tool",
    });
    expect(created.status).toBe(201);
    const { client_id: clientId, client_secret: firstSecret } = (await created.json()) as { client_id: string; client_secret: string };
    expect(firstSecret).toBeTruthy();

    const listed = await request("/admin/oauth-clients", second.cookie);
    const listText = await listed.text();
    expect(listText).not.toContain(firstSecret);
    expect(JSON.parse(listText) as AdminOAuthClient[]).toEqual(expect.arrayContaining([expect.objectContaining({ client_id: clientId, client_name: "Tool" })]));

    const updated = await request("/admin/oauth-clients/update", second.cookie, { client_id: clientId, update: { client_name: "Renamed" } });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ client_id: clientId, client_name: "Renamed" });

    const rotated = (await (await request("/admin/oauth-clients/rotate-secret", second.cookie, { client_id: clientId })).json()) as { client_secret: string };
    expect(rotated.client_secret).toBeTruthy();
    expect(rotated.client_secret).not.toBe(firstSecret);

    expect((await request("/admin/oauth-clients/delete", first.cookie, { client_id: clientId })).status).toBe(200);
    expect(await db.$count(oauthClient, eq(oauthClient.clientId, clientId))).toBe(0);
    expect((await request("/admin/oauth-clients/delete", first.cookie, { client_id: clientId })).status).toBe(404);

    expect(await db.select().from(accountActivity).orderBy(accountActivity.createdAt)).toMatchObject([
      { type: "admin.oauth_client.created", userId: null, actorUserId: first.id, metadata: { client_id: clientId } },
      { type: "admin.oauth_client.updated", actorUserId: second.id, metadata: { client_id: clientId } },
      { type: "admin.oauth_client.secret_rotated", actorUserId: second.id, metadata: { client_id: clientId } },
      { type: "admin.oauth_client.deleted", actorUserId: first.id, metadata: { client_id: clientId } },
    ]);
  });

  it("marks a client as internal on create and update, and refuses anything but a boolean", async () => {
    const admin = await createUser("totp", { admin: true });
    const body = { redirect_uris: ["https://client.test/callback"], client_name: "Internal tool" };
    const internalOf = async (clientId: string) => (await db.select().from(oauthClient).where(eq(oauthClient.clientId, clientId)))[0]?.internal;
    const clients = await db.$count(oauthClient);

    expect((await request("/admin/oauth-clients/create", admin.cookie, { ...body, internal: "yes" })).status).toBe(400);
    expect(await db.$count(oauthClient)).toBe(clients);

    const created = await request("/admin/oauth-clients/create", admin.cookie, { ...body, internal: true });
    expect(created.status).toBe(201);
    const { client_id: clientId } = (await created.json()) as { client_id: string };
    expect(await internalOf(clientId)).toBe(true);

    const update = (values: object) => request("/admin/oauth-clients/update", admin.cookie, { client_id: clientId, update: values });
    expect((await update({ internal: "no" })).status).toBe(400);
    expect((await update({ client_name: "Renamed" })).status).toBe(200);
    expect(await internalOf(clientId)).toBe(true);
    expect((await update({ internal: false })).status).toBe(200);
    expect(await internalOf(clientId)).toBe(false);
    expect((await request("/admin/oauth-clients/update", admin.cookie, { client_id: "unknown", update: { internal: true } })).status).toBe(404);
  });

  it("clears the post-logout redirect URIs and the scopes when they are emptied", async () => {
    const admin = await createUser("totp", { admin: true });
    const created = await request("/admin/oauth-clients/create", admin.cookie, {
      redirect_uris: ["https://client.test/callback"],
      post_logout_redirect_uris: ["https://client.test/bye"],
      scope: "openid",
    });
    const { client_id: clientId } = (await created.json()) as { client_id: string };

    const update = { client_name: "Cleared", post_logout_redirect_uris: [], scope: "" };
    const updated = await request("/admin/oauth-clients/update", admin.cookie, { client_id: clientId, update });

    expect(updated.status).toBe(200);
    const [stored] = await db.select().from(oauthClient).where(eq(oauthClient.clientId, clientId));
    expect(stored).toMatchObject({ name: "Cleared", postLogoutRedirectUris: null, scopes: null });
  });
});

it("announces the organization to the site of an approved claim, with its new owner", async () => {
  const admin = await createUser("totp", { admin: true });
  const claimant = await createUser(null);
  const id = randomUUID();
  await db.insert(organization).values({ id, name: "Claimed", slug: "claimed", createdAt: new Date() });
  const [claim] = await db.insert(organizationClaim).values({ organizationId: id, userId: claimant.id, siteId, proofUrl: "https://proof.test" }).returning();

  const decided = await request("/admin/organization-claims/decide", admin.cookie, { id: claim!.id, approve: true });
  expect(decided.status, await decided.clone().text()).toBe(200);
  const types = (await db.select().from(webhookDelivery)).map((row) => (row.payload as { type: string }).type);
  expect(types.sort()).toEqual(["organization.created", "organization.member.added"]);
});
