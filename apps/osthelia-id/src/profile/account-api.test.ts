import { createHash, randomUUID } from "node:crypto";
import { ErrorCode } from "@osthelia/id-contract";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { hashPassword, makeSignature, symmetricEncrypt } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { loadSites } from "../auth/auth.ts";
import type { Db } from "../db/index.ts";
import {
  account,
  accountActivity,
  member,
  organization,
  passkey,
  rateLimit,
  session,
  site,
  twoFactor,
  user,
  userSite,
  userSocial,
  verification,
  webhookDelivery,
} from "../db/schema/index.ts";
import { createTestDatabase } from "../db/test-database.ts";

const origin = "https://site.test";
const central = "https://auth.osthelia.test";
const secret = "test-only-secret-0123456789abcdef0123456789";
const key = "site-service-key";
const restrictedKey = "restricted-key";
let db: Db;
let drop: () => Promise<void>;
let server: ReturnType<typeof createApp>;
let subscribedSite: string;

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  const [subscribed] = await db
    .insert(site)
    .values([
      {
        host: new URL(origin).host,
        slug: "site",
        name: "Site",
        homeUrl: origin,
        emailFrom: "no-reply@site.test",
        defaultLocale: "en",
        webhookUrl: `${origin}/webhook`,
        webhookSecret: "test-secret",
        serviceKeyHash: createHash("sha256").update(key).digest("hex"),
        serviceScopes: ["profiles:read", "sessions:read", "sessions:revoke"],
      },
      {
        host: "other.test",
        slug: "other",
        name: "Other site",
        homeUrl: "https://other.test",
        emailFrom: "no-reply@other.test",
        defaultLocale: "en",
        webhookUrl: "https://other.test/webhook",
        webhookSecret: "other-secret",
        serviceKeyHash: createHash("sha256").update(restrictedKey).digest("hex"),
      },
    ])
    .returning({ id: site.id });
  subscribedSite = subscribed!.id;
  server = createApp({
    db,
    sites: await loadSites(db),
    centralUrl: new URL(central),
    passkeyRpId: "osthelia.test",
    secret,
    trustedProxies: [],
    sendEmail: async () => {},
  });
});

afterAll(async () => drop?.());
beforeEach(async () => {
  await db.delete(rateLimit);
  await db.delete(user);
  await db.delete(webhookDelivery);
});

async function createUser(username: string) {
  const id = randomUUID();
  await db.insert(user).values({ id, name: username, username: username.toLowerCase(), displayUsername: username, email: `${username}@site.test` });
  return { id, ...(await createSession(id)) };
}

/** A session on the subscribed site, or on another site or the central host (null). */
async function createSession(id: string, siteId: string | null = subscribedSite) {
  const ctx = await server.auth.$context;
  const { token, id: sessionId } = await ctx.internalAdapter.createSession(id, false, { siteId });
  const signature = await makeSignature(token, secret);
  return { token, sessionId, cookie: `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(`${token}.${signature}`)}` };
}

function request(path: string, cookie?: string, body?: unknown, host = origin, requestOrigin = host) {
  const headers = new Headers(cookie ? { cookie } : undefined);
  if (body === undefined) return server.app.request(`${host}/o-id/${path}`, { headers });
  headers.set("origin", requestOrigin);
  headers.set("content-type", "application/json");
  return server.app.request(`${host}/o-id/${path}`, { method: "POST", body: JSON.stringify(body), headers });
}

function bulk(ids: string[], serviceKey?: string) {
  return server.internal.request("http://internal.test/internal/profiles", {
    method: "POST",
    body: JSON.stringify({ ids }),
    headers: { "content-type": "application/json", ...(serviceKey && { authorization: `Bearer ${serviceKey}` }) },
  });
}

it("updates and clears a shared profile and queues the resulting snapshot for subscribed sites", async () => {
  const own = await createUser("own");
  await db.insert(userSite).values({ userId: own.id, siteId: subscribedSite });
  const socials = [
    { platform: "bluesky", handle: "own.example" },
    { platform: "discord", handle: "own" },
  ];
  const input = { name: "Updated", username: "New_Username", pronouns: "他 / they", bio: "a".repeat(2000), socials };
  const updated = await request("profile", own.cookie, input);
  expect(updated.status, await updated.clone().text()).toBe(200);
  expect(await updated.json()).toMatchObject({ id: own.id, ...input });
  const [event, ...otherEvents] = await db.select().from(webhookDelivery);
  expect(event).toMatchObject({ siteId: subscribedSite, event: "user.updated", payload: { type: "user.updated", data: { user: input } } });
  expect(otherEvents).toEqual([]);
  expect(await (await request("get-session", own.cookie)).json()).toMatchObject({ user: { socials, bio: input.bio, username: input.username } });
  // Stored the way the username plugin stores it, so that signing in with it works.
  expect((await db.select().from(user).where(eq(user.id, own.id)))[0]).toMatchObject({ username: "new_username", displayUsername: "New_Username" });
  expect(await (await request("profile", own.cookie, { socials: [], pronouns: null, bio: null })).json()).toMatchObject({
    socials: [],
    pronouns: null,
    bio: null,
    username: input.username,
  });
  expect(await (await request("profile", own.cookie)).json()).toMatchObject({ socials: [], pronouns: null, bio: null });
});

it("validates updates and refuses anonymous and cross-origin requests", async () => {
  const own = await createUser("own");
  await createUser("taken");
  expect((await request("profile")).status).toBe(401);
  expect(await (await request("profile", own.cookie, { name: "Cross-site" }, origin, central)).json()).toMatchObject({ code: ErrorCode.INVALID_ORIGIN });
  for (const [input, code] of [
    [{ username: "a" }, ErrorCode.USERNAME_TOO_SHORT],
    [{ username: "a".repeat(33) }, ErrorCode.USERNAME_TOO_LONG],
    [{ username: "taken" }, ErrorCode.USERNAME_IS_ALREADY_TAKEN],
    [{ username: "Taken" }, ErrorCode.USERNAME_IS_ALREADY_TAKEN],
    [{ pronouns: "a".repeat(65) }, ErrorCode.VALIDATION_ERROR],
    [{ bio: "a".repeat(2001) }, ErrorCode.VALIDATION_ERROR],
    [{ socials: [{ platform: "", handle: "name" }] }, ErrorCode.VALIDATION_ERROR],
    [{ image: "https://not-a-provider.test/own.png" }, ErrorCode.VALIDATION_ERROR],
  ] as const) {
    expect(await (await request("profile", own.cookie, input)).json()).toMatchObject({ code });
  }
  expect(await (await request("update-user", own.cookie, { image: "https://not-a-provider.test/own.png" })).json()).toMatchObject({
    code: ErrorCode.FIELD_NOT_ALLOWED,
  });
  expect(await (await request("update-user", own.cookie, { image: null })).json()).toMatchObject({ code: ErrorCode.FIELD_NOT_ALLOWED });
  expect(await (await request("profile", own.cookie)).json()).toMatchObject({ username: "own", pronouns: null });
});

it("requires a scoped site key to return a bounded, ordered batch of shared profiles", async () => {
  const one = await createUser("one");
  const two = await createUser("two");
  expect(await (await bulk([one.id])).json()).toMatchObject({ code: ErrorCode.INVALID_SERVICE_KEY });
  expect(await (await bulk([one.id], restrictedKey)).json()).toMatchObject({ code: ErrorCode.MISSING_SCOPE });
  expect(await (await bulk(["bad-id"], key)).json()).toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
  expect(await (await bulk(Array<string>(101).fill(one.id), key)).json()).toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
  await db.insert(userSocial).values([
    { userId: two.id, platform: "bluesky", handle: "second", position: 1 },
    { userId: two.id, platform: "discord", handle: "first", position: 0 },
  ]);
  await db.insert(account).values([
    { id: randomUUID(), userId: two.id, providerId: "twitch", accountId: "123", providerUsername: "streamer" },
    { id: randomUUID(), userId: two.id, providerId: "discord", accountId: "456" },
    { id: randomUUID(), userId: two.id, providerId: "credential", accountId: two.id },
  ]);
  const [team] = await db.insert(organization).values({ name: "Team", slug: "team", createdAt: new Date() }).returning();
  await db.insert(member).values({ id: randomUUID(), userId: two.id, organizationId: team!.id, role: "owner", createdAt: new Date() });

  const response = await bulk([two.id, randomUUID(), one.id, two.id], key);
  expect(response.status, await response.clone().text()).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toMatchObject({
    users: [
      {
        id: two.id,
        socials: [
          { platform: "discord", handle: "first" },
          { platform: "bluesky", handle: "second" },
        ],
        linked_accounts: [
          { provider: "discord", id: "456", username: null },
          { provider: "twitch", id: "123", username: "streamer" },
        ],
        organizations: [{ id: team!.id, slug: "team", role: "owner" }],
      },
      { id: one.id, socials: [], linked_accounts: [], organizations: [] },
    ],
  });
});

it("lists and revokes only the caller's sessions and signs out on both hosts", async () => {
  const own = await createUser("own");
  const otherDevice = await createSession(own.id);
  const someoneElse = await createUser("someone_else");
  const list = await request("account/sessions", own.cookie);
  expect(await list.clone().json()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: own.sessionId, current: true }),
      expect.objectContaining({ id: otherDevice.sessionId, current: false }),
    ]),
  );
  expect(await list.text()).not.toContain(otherDevice.token);
  await request("account/sessions/revoke", own.cookie, { id: someoneElse.sessionId });
  expect((await request("profile", someoneElse.cookie)).status).toBe(200);
  expect((await request("account/sessions/revoke", own.cookie, { id: otherDevice.sessionId })).status).toBe(200);
  expect((await request("profile", otherDevice.cookie, undefined, central)).status).toBe(401);
  const centralSession = await createSession(own.id, null);
  await db.insert(userSite).values({ userId: own.id, siteId: subscribedSite });
  const all = await request("account/sessions/revoke", own.cookie, { all: true });
  expect(all.headers.getSetCookie().some((cookie) => cookie.includes("Max-Age=0"))).toBe(true);
  expect((await request("profile", own.cookie)).status).toBe(401);
  expect((await request("profile", centralSession.cookie, undefined, central)).status).toBe(401);
  expect(await db.select().from(webhookDelivery)).toMatchObject([{ event: "sessions.revoked", payload: { data: { user_id: own.id } } }]);
});

it("queues one event when the legacy endpoint revokes multiple sessions", async () => {
  const own = await createUser("own");
  await createSession(own.id);
  await createSession(own.id);
  await db.insert(userSite).values({ userId: own.id, siteId: subscribedSite });

  expect((await request("revoke-other-sessions", own.cookie, {})).status).toBe(200);
  expect((await request("revoke-other-sessions", own.cookie, {})).status).toBe(200);
  expect(await db.select().from(webhookDelivery)).toMatchObject([{ event: "sessions.revoked", payload: { data: { user_id: own.id } } }]);
});

it("exports account data without authentication secrets and requires a fresh session to delete", async () => {
  const own = await createUser("own");
  await db.insert(account).values({
    id: randomUUID(),
    userId: own.id,
    accountId: "12345",
    providerId: "discord",
    accessToken: "private-provider-access",
    refreshToken: "private-provider-refresh",
  });
  await db.insert(userSite).values({ userId: own.id, siteId: subscribedSite });
  await db.insert(verification).values({
    id: randomUUID(),
    identifier: "reset-password:test-token",
    value: own.id,
    expiresAt: new Date(Date.now() + 60_000),
  });
  await db.insert(passkey).values({
    id: randomUUID(),
    userId: own.id,
    name: "Test passkey",
    publicKey: "test-public-key",
    credentialID: "test-credential-id",
    counter: 0,
    deviceType: "singleDevice",
    backedUp: false,
  });
  const download = await request("account/export", own.cookie);
  expect(download.status, await download.clone().text()).toBe(200);
  expect(download.headers.get("content-disposition")).toContain("attachment");
  expect(await download.clone().json()).toMatchObject({
    profile: { id: own.id },
    passkeys: [{ name: "Test passkey", domain: "osthelia.test" }],
    sites: [{ site: "site" }],
  });
  const exported = await download.text();
  expect(exported).not.toContain(own.token);
  expect(exported).not.toContain("private-provider-");

  await db
    .update(session)
    .set({ createdAt: new Date(0) })
    .where(eq(session.id, own.sessionId));
  expect(await (await request("account/delete", own.cookie, { confirm: true })).json()).toMatchObject({ code: ErrorCode.SESSION_NOT_FRESH });
  const fresh = await createSession(own.id);
  expect(await (await request("account/delete", fresh.cookie, {})).json()).toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
  const removed = await request("account/delete", fresh.cookie, { confirm: true });
  expect(removed.status, await removed.clone().text()).toBe(200);
  expect((await request("profile", fresh.cookie)).status).toBe(401);
  expect(await (await bulk([own.id], key)).json()).toEqual({ users: [] });
  expect(await db.select().from(verification).where(eq(verification.value, own.id))).toEqual([]);
  expect(await db.select().from(webhookDelivery)).toMatchObject([{ event: "user.deleted", payload: { data: { user_id: own.id } } }]);
});

describe("export and deletion", () => {
  const password = "test-password-1234";
  const totpSecret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
  const totp = (offset = 0) => createOTP(base32.decode(totpSecret)).hotp(Math.floor(Date.now() / 30_000) + offset);
  const exportWith = (cookie: string, body: object) => request("account/export", cookie, body);

  async function withPassword(username: string) {
    const created = await createUser(username);
    await db
      .insert(account)
      .values({ id: randomUUID(), userId: created.id, providerId: "credential", accountId: created.id, password: await hashPassword(password) });
    return created;
  }

  async function withTwoFactor(username: string) {
    const created = await createUser(username);
    const ctx = await server.auth.$context;
    await db.insert(twoFactor).values({
      id: randomUUID(),
      userId: created.id,
      secret: await symmetricEncrypt({ key: ctx.secretConfig, data: `base32:${totpSecret}` }),
      backupCodes: await symmetricEncrypt({ key: ctx.secretConfig, data: "[]" }),
      verified: true,
    });
    await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, created.id));
    return created;
  }

  it("let an account without a password set one, after a recent sign-in", async () => {
    const own = await createUser("without_password");
    const set = async (cookie: string, body: object) => (await request("set-password", cookie, body)).json();
    expect(await set(own.cookie, { newPassword: password })).toMatchObject({ code: ErrorCode.EMAIL_NOT_VERIFIED });
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, own.id));

    await db
      .update(session)
      .set({ createdAt: new Date(Date.now() - 11 * 60_000) })
      .where(eq(session.id, own.sessionId));
    expect(await set(own.cookie, { newPassword: password })).toMatchObject({ code: ErrorCode.SESSION_NOT_FRESH });

    const fresh = await createSession(own.id);
    await db.delete(rateLimit);
    expect(await set(fresh.cookie, { newPassword: "short" })).toMatchObject({ code: "PASSWORD_TOO_SHORT" });
    expect(await set(fresh.cookie, { newPassword: password })).toEqual({ status: true });
    expect(await set(fresh.cookie, { newPassword: "another-password" })).toMatchObject({ code: "PASSWORD_ALREADY_SET" });
    // The new password now confirms the other actions.
    expect((await request("account/export", fresh.cookie, { password })).status).toBe(200);
    expect(await db.$count(accountActivity, eq(accountActivity.type, "password.changed"))).toBe(1);
  });

  it("ask an account with 2FA and no password for a code before setting one", async () => {
    const own = await withTwoFactor("code_only");
    await db.delete(account).where(eq(account.userId, own.id));
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, own.id));
    const set = async (body: object) => (await request("set-password", own.cookie, { newPassword: password, ...body })).json();

    expect(await set({})).toMatchObject({ code: ErrorCode.REAUTHENTICATION_REQUIRED });
    expect(await set({ code: await totp(-10) })).toMatchObject({ code: ErrorCode.INVALID_CODE });
    expect(await set({ code: await totp() })).toEqual({ status: true });
  });

  it("need the password of an account that has one", async () => {
    const own = await withPassword("with_password");
    expect(await (await request("account/export", own.cookie)).json()).toMatchObject({ code: ErrorCode.REAUTHENTICATION_REQUIRED });
    expect(await (await exportWith(own.cookie, { password: "wrong-password" })).json()).toMatchObject({ code: ErrorCode.INVALID_PASSWORD });
    const exported = await exportWith(own.cookie, { password });
    expect(exported.status, await exported.clone().text()).toBe(200);
    expect(await exported.json()).toMatchObject({ profile: { id: own.id } });

    expect(await (await request("account/delete", own.cookie, { confirm: true })).json()).toMatchObject({ code: ErrorCode.REAUTHENTICATION_REQUIRED });
    expect(await (await request("account/delete", own.cookie, { confirm: true, code: await totp() })).json()).toMatchObject({ code: ErrorCode.INVALID_CODE });
    expect((await request("account/delete", own.cookie, { confirm: true, password })).status).toBe(200);
    expect(await db.$count(user, eq(user.id, own.id))).toBe(0);
  });

  it("need a current two-factor code, once, from an account with 2FA", async () => {
    const own = await withTwoFactor("with_two_factor");
    expect(await (await exportWith(own.cookie, {})).json()).toMatchObject({ code: ErrorCode.REAUTHENTICATION_REQUIRED });
    expect(await (await exportWith(own.cookie, { code: await totp(-10) })).json()).toMatchObject({ code: ErrorCode.INVALID_CODE });
    const current = await totp();
    expect((await exportWith(own.cookie, { code: current })).status).toBe(200);

    // Each path allows three attempts in ten seconds, so the rest goes to deletion.
    expect(await (await request("account/delete", own.cookie, { confirm: true, password })).json()).toMatchObject({ code: ErrorCode.INVALID_PASSWORD });
    expect(await (await request("account/delete", own.cookie, { confirm: true, code: current })).json()).toMatchObject({ code: ErrorCode.INVALID_CODE });
    expect(await db.$count(user, eq(user.id, own.id))).toBe(1);
  });

  it("need a sign-in within 10 minutes from an account without a password or 2FA", async () => {
    const own = await createUser("without_either");
    await db
      .update(session)
      .set({ createdAt: new Date(Date.now() - 11 * 60 * 1000) })
      .where(eq(session.id, own.sessionId));
    expect(await (await request("account/export", own.cookie)).json()).toMatchObject({ code: ErrorCode.SESSION_NOT_FRESH });
    expect(await (await request("account/delete", own.cookie, { confirm: true })).json()).toMatchObject({ code: ErrorCode.SESSION_NOT_FRESH });

    const recent = await createSession(own.id);
    expect((await request("account/export", recent.cookie)).status).toBe(200);
    expect((await request("account/delete", recent.cookie, { confirm: true })).status).toBe(200);
  });

  it("limit how many passwords can be tried", async () => {
    const own = await withPassword("guessed");
    const statuses = [];
    for (let attempt = 0; attempt < 4; attempt++) statuses.push((await exportWith(own.cookie, { password: `guess-${attempt}` })).status);
    expect(statuses).toEqual([400, 400, 400, 429]);
  });
});

function check(cookie = "", serviceKey = key) {
  return server.internal.request("/internal/session", { headers: { cookie, authorization: `Bearer ${serviceKey}` } });
}

it("isolates internal routes and requires the site's session scope", async () => {
  const { cookie } = await createUser("private");
  const headers = { cookie, authorization: `Bearer ${key}` };
  expect((await server.app.request("/internal/session", { headers })).status).toBe(404);
  expect((await server.app.request("/internal/profiles", { method: "POST", headers })).status).toBe(404);
  expect(await (await check(cookie, "wrong")).json()).toMatchObject({ code: ErrorCode.INVALID_SERVICE_KEY });
  const denied = await check(cookie, restrictedKey);
  expect(denied.status).toBe(403);
  expect(await denied.json()).toMatchObject({ code: ErrorCode.MISSING_SCOPE });
  expect(await db.select().from(userSite)).toEqual([]);
});

it("uses the current key and scopes to attribute a visit to its site", async () => {
  const { id } = await createUser("rotate");
  const other = eq(site.slug, "other");
  const rotated = "rotated-service-key";
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  try {
    const [caller] = await db
      .update(site)
      .set({ serviceScopes: ["sessions:read"] })
      .where(other)
      .returning({ id: site.id });
    const { cookie } = await createSession(id, caller!.id);
    expect(await (await check(cookie, restrictedKey)).json()).toHaveProperty("session");
    expect(await db.select().from(userSite)).toMatchObject([{ userId: id, siteId: caller!.id }]);
    await db
      .update(site)
      .set({ serviceKeyHash: hash(rotated) })
      .where(other);
    expect((await check(cookie, restrictedKey)).status).toBe(401);
    expect(await (await check(cookie, rotated)).json()).toHaveProperty("session");
    expect((await bulk([id], rotated)).status).toBe(403);
  } finally {
    await db
      .update(site)
      .set({ serviceScopes: [], serviceKeyHash: hash(restrictedKey) })
      .where(other);
  }
});

it("returns the full profile, records visits and observes revocation on the next check", async () => {
  const { id, cookie, sessionId } = await createUser("visitor");
  await db.insert(account).values({ id: randomUUID(), userId: id, providerId: "discord", accountId: "123", accessToken: "hidden" });
  await db.insert(organization).values({ id: "42", name: "Team", slug: "team-42", createdAt: new Date() });
  await db.insert(member).values({ id: randomUUID(), organizationId: "42", userId: id, role: "owner", createdAt: new Date() });
  const response = await check(cookie);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({
    session: { id: sessionId, expires_at: expect.any(String) },
    user: {
      id,
      name: "visitor",
      email: "visitor@site.test",
      email_verified: false,
      username: "visitor",
      picture: null,
      pronouns: null,
      bio: null,
      socials: [],
      linked_accounts: [{ provider: "discord", id: "123", username: null }],
      organizations: [{ id: "42", slug: "team-42", role: "owner" }],
    },
  });
  const [first] = await db.select().from(userSite);
  expect(first).toMatchObject({ userId: id, siteId: subscribedSite });
  await check(cookie);
  const [last] = await db.select().from(userSite);
  expect(last!.firstSeenAt).toEqual(first!.firstSeenAt);
  expect(last!.lastSeenAt.getTime()).toBeGreaterThan(first!.lastSeenAt.getTime());
  await request("account/sessions/revoke", cookie, { all: true });
  expect(await (await check(cookie)).json()).toBeNull();
  expect(await db.select().from(userSite)).toEqual([last]);
});

it("ignores absent, tampered and expired cookies without recording visits", async () => {
  const { cookie, token } = await createUser("expired");
  for (const invalid of ["", cookie + "x", cookie.split("=")[0] + "=" + token]) expect(await (await check(invalid)).json()).toBeNull();
  await db
    .update(session)
    .set({ expiresAt: new Date(0) })
    .where(eq(session.token, token));
  expect(await (await check(cookie)).json()).toBeNull();
  expect(await db.select().from(userSite)).toEqual([]);
});

it.runIf(process.env.SESSION_BENCH)(
  "measures in-process session latency at 200 checks/s",
  async () => {
    const { cookie, id } = await createUser("benchmark");
    const password = "benchmark-password";
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, id));
    await db.insert(account).values({ id: randomUUID(), accountId: id, userId: id, providerId: "credential", password: await hashPassword(password) });
    const times: number[] = [];
    const start = performance.now();
    const waitUntil = (ms: number) => new Promise((resolve) => setTimeout(resolve, Math.max(0, start + ms - performance.now())));
    const logins = Array.from({ length: 120 }, async (_, i) => {
      await waitUntil(i * 50);
      const response = await server.app.request(
        origin + "/o-id/sign-in/email",
        {
          method: "POST",
          headers: { origin, "content-type": "application/json" },
          body: JSON.stringify({ email: "benchmark@site.test", password }),
        },
        { incoming: { socket: { remoteAddress: "10.0.0." + (i + 1) } } } as never,
      );
      expect(response.status).toBe(200);
    });
    const checks = Array.from({ length: 1200 }, async (_, i) => {
      await waitUntil(i * 5);
      const before = performance.now();
      const result = await (await check(cookie)).json();
      if (i >= 200) times.push(performance.now() - before);
      expect(result).toHaveProperty("session");
    });
    await Promise.all([...logins, ...checks]);
    times.sort((a, b) => a - b);
    process.stdout.write("Session latency (ms) " + JSON.stringify({ p50: times[499], p95: times[949], p99: times[989] }) + "\n");
  },
  15000,
);

describe("revoking sessions with a service key", () => {
  const revoke = (id: string, serviceKey = key) =>
    server.internal.request(`/internal/users/${id}/revoke-sessions`, { method: "POST", headers: { authorization: `Bearer ${serviceKey}` } });

  it("ends every session of a user of the site, logs it and tells the user's sites", async () => {
    const { id, cookie } = await createUser("compromised");
    const central = await createSession(id, null);
    await db.insert(userSite).values({ userId: id, siteId: subscribedSite });

    const response = await revoke(id.toUpperCase());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(await db.select().from(session).where(eq(session.userId, id))).toEqual([]);
    expect(await (await check(cookie)).json()).toBeNull();
    expect(await (await check(central.cookie)).json()).toBeNull();
    expect(await db.select().from(webhookDelivery)).toMatchObject([{ event: "sessions.revoked", payload: { data: { user_id: id } } }]);
    expect(await db.select().from(accountActivity).where(eq(accountActivity.userId, id))).toMatchObject([
      { type: "admin.user.sessions_revoked", actorUserId: null, siteId: subscribedSite },
    ]);
  });

  it("refuses users the site has never seen and unknown IDs", async () => {
    const { id } = await createUser("elsewhere");

    for (const target of [id, randomUUID(), "not-a-uuid"]) {
      const response = await revoke(target);
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: ErrorCode.USER_NOT_FOUND });
    }
    expect(await db.select().from(session).where(eq(session.userId, id))).toHaveLength(1);
    expect(await db.select().from(webhookDelivery)).toEqual([]);
    expect(await db.select().from(accountActivity).where(eq(accountActivity.userId, id))).toEqual([]);
  });

  it("requires a valid key with the sessions:revoke scope, on the internal port only", async () => {
    const { id } = await createUser("protected");
    await db.insert(userSite).values({ userId: id, siteId: subscribedSite });

    expect((await revoke(id, "wrong")).status).toBe(401);
    const denied = await revoke(id, restrictedKey);
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ code: ErrorCode.MISSING_SCOPE });
    const publicPort = await server.app.request(`/internal/users/${id}/revoke-sessions`, { method: "POST", headers: { authorization: `Bearer ${key}` } });
    expect(publicPort.status).toBe(404);
    expect(await db.select().from(session).where(eq(session.userId, id))).toHaveLength(1);
  });
});
