import { randomUUID } from "node:crypto";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import type { AccountActivityPage } from "@osthelia/id-contract";
import { createEmailVerificationToken } from "better-auth/api";
import { hashPassword, makeSignature } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { createApp } from "../app.ts";
import type { Db } from "../db/index.ts";
import { account, accountActivity, ostheliaAdmin, site, user } from "../db/schema/index.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { loadSites } from "./auth.ts";

const host = "gc-stats.test";
const centralHost = "auth.osthelia.test";
const secret = "test-only-secret-0123456789abcdef0123456789";
const password = "correct horse battery staple";
const newPassword = "another strong password";
const proxy = { incoming: { socket: { remoteAddress: "10.0.0.5" } } } as never;

let db: Db;
let drop: () => Promise<void>;
let instance: ReturnType<typeof createApp>;
let siteId: string;
let nextIp = 0;

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  const [registered] = await db
    .insert(site)
    .values({ host, slug: "gc-stats", name: "GC Stats", homeUrl: `https://${host}`, emailFrom: `no-reply@${host}`, defaultLocale: "en" })
    .returning();
  siteId = registered!.id;
  instance = createApp({
    db,
    sites: await loadSites(db),
    centralUrl: new URL(`https://${centralHost}`),
    passkeyRpId: "osthelia.test",
    secret,
    trustedProxies: ["10.0.0.0/8"],
    sendEmail: async () => {},
  });
});

afterAll(() => drop?.());
beforeEach(() => db.delete(accountActivity));

function request(
  path: string,
  { body, cookie, ip = `198.51.100.${++nextIp}`, hostname = host }: { body?: object; cookie?: string; ip?: string; hostname?: string } = {},
) {
  const headers = { origin: `https://${hostname}`, "x-forwarded-for": `${ip}, 10.0.0.4`, ...(cookie && { cookie }) };
  return instance.app.request(
    `https://${hostname}/o-id${path}`,
    body ? { method: "POST", body: JSON.stringify(body), headers: { ...headers, "content-type": "application/json" } } : { headers },
    proxy,
  );
}

/** A user with a session on the given host. A `totp` session's user has 2FA turned on. */
async function createUser(authMethod?: string, hostname = host) {
  const id = randomUUID();
  const email = `${id}@example.test`;
  await db.insert(user).values({ id, email, name: "Test", emailVerified: true, twoFactorEnabled: authMethod === "totp" });
  await db.insert(account).values({ id: randomUUID(), userId: id, providerId: "credential", accountId: id, password: await hashPassword(password) });
  const ctx = await instance.auth.$context;
  const session = await ctx.internalAdapter.createSession(id, false, { authMethod, siteId: hostname === host ? siteId : null });
  return { id, email, cookie: `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(`${session.token}.${await makeSignature(session.token, secret)}`)}` };
}

function cookieFrom(response: Response, suffix: string): string {
  return response.headers
    .getSetCookie()
    .find((header) => header.startsWith(`__Host-osthelia.${suffix}=`))!
    .split(";", 1)[0]!;
}

const activityFor = (id: string) => db.select().from(accountActivity).where(eq(accountActivity.userId, id));

it("writes one login for a successful login and one failure for each admitted bad password", async () => {
  const { id, email } = await createUser();
  const ip = "203.0.113.15";
  const signIn = (email: string, password: string) => request("/sign-in/email", { body: { email, password }, ip });
  expect((await signIn(email, password)).status).toBe(200);
  expect((await signIn(email, "wrong password")).status).toBe(401);
  expect((await signIn("unknown@example.test", "wrong password")).status).toBe(401);
  expect((await signIn(email, "wrong password")).status).toBe(429);

  expect(await db.select().from(accountActivity)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: "login", userId: id, actorUserId: id, ipAddress: ip, siteId }),
      expect.objectContaining({ type: "login.failed", userId: id, actorUserId: null, ipAddress: ip, siteId }),
      expect.objectContaining({ type: "login.failed", userId: null, actorUserId: null, ipAddress: ip, siteId }),
    ]),
  );
  expect(await db.$count(accountActivity)).toBe(3);
});

it("audits only completed password changes, password resets and confirmed email changes", async () => {
  const { id, email, cookie } = await createUser();
  const change = (currentPassword: string) => request("/change-password", { cookie, body: { currentPassword, newPassword } });
  expect((await change("wrong password")).status).toBe(400);
  expect(await activityFor(id)).toHaveLength(0);
  expect((await change(password)).status).toBe(200);
  expect((await activityFor(id)).map(({ type }) => type)).toEqual(["password.changed"]);

  const ctx = await instance.auth.$context;
  const reset = randomUUID();
  await ctx.internalAdapter.createVerificationValue({ identifier: `reset-password:${reset}`, value: id, expiresAt: new Date(Date.now() + 60_000) });
  const resetPassword = () => request("/reset-password", { body: { token: reset, newPassword: password } });
  expect((await resetPassword()).status).toBe(200);
  expect((await resetPassword()).status).toBe(400);

  const updateTo = `${randomUUID()}@example.test`;
  const token = await createEmailVerificationToken(secret, email, updateTo, 60, { requestType: "change-email-verification", userId: id });
  const verifyEmail = () => request(`/verify-email?token=${encodeURIComponent(token)}`);
  expect((await verifyEmail()).status).toBe(200);
  expect((await verifyEmail()).status).toBe(401);
  expect(await activityFor(id)).toEqual(expect.arrayContaining([expect.objectContaining({ type: "email.changed", actorUserId: id, siteId })]));
  expect((await activityFor(id)).map(({ type }) => type).sort()).toEqual(["email.changed", "password.changed", "password.changed"]);
  expect((await db.select({ email: user.email }).from(user).where(eq(user.id, id)))[0]?.email).toBe(updateTo);
});

it("distinguishes 2FA enrollment from a completed sign-in and records one entry per change or attempt", async () => {
  const { id, email, cookie } = await createUser();
  const enable = await request("/two-factor/enable", { cookie, body: { password } });
  expect(enable.status).toBe(200);
  const { totpURI, backupCodes } = (await enable.json()) as { totpURI: string; backupCodes: string[] };
  expect(await activityFor(id)).toHaveLength(0);
  const key = base32.decode(new URL(totpURI).searchParams.get("secret")!);
  const code = await createOTP(key).hotp(Math.floor(Date.now() / 30_000));
  const enroll = await request("/two-factor/verify-totp", { cookie, body: { code } });
  expect(enroll.status).toBe(200);
  expect((await activityFor(id)).map(({ type }) => type)).toEqual(["two_factor.enabled"]);

  const signIn = await request("/sign-in/email", { body: { email, password } });
  expect(await signIn.json()).toMatchObject({ twoFactorRedirect: true });
  expect((await activityFor(id)).map(({ type }) => type)).toEqual(["two_factor.enabled"]);
  const challenge = cookieFrom(signIn, "two_factor");
  const backup = (code: string) => request("/two-factor/verify-backup-code", { cookie: challenge, body: { code } });
  expect((await backup("wrong-code")).status).toBe(401);
  const signedIn = await backup(backupCodes[0]!);
  expect(signedIn.status).toBe(200);
  const active = cookieFrom(signedIn, "session_token");
  const rotateCodes = await request("/two-factor/generate-backup-codes", { cookie: active, body: { password } });
  expect(rotateCodes.status).toBe(200);
  expect((await request("/two-factor/disable", { cookie: active, body: { password } })).status).toBe(200);
  expect((await activityFor(id)).map(({ type }) => type).sort()).toEqual([
    "login",
    "login.failed",
    "two_factor.backup_codes_regenerated",
    "two_factor.disabled",
    "two_factor.enabled",
  ]);
});

it("limits account reads to the session owner and admin reads to strong central admin sessions", async () => {
  const member = await createUser("passkey");
  const admin = await createUser("password", centralHost);
  const strong = await createUser("totp", centralHost);
  await db.insert(ostheliaAdmin).values([{ userId: admin.id }, { userId: strong.id }]);

  const createdAt = new Date();
  await db.insert(accountActivity).values([
    { userId: member.id, type: "login", createdAt },
    { userId: member.id, type: "password.changed", createdAt },
    { userId: admin.id, type: "login" },
  ]);
  const own = (path: string) => request(path, { cookie: member.cookie });
  const first = await own(`/account/activity?limit=1&user_id=${admin.id}`);
  expect(first.headers.get("cache-control")).toBe("private, no-store");
  const page = (await first.json()) as AccountActivityPage;
  expect(page.entries).toMatchObject([{ user_id: member.id }]);
  expect(page.next_cursor).toBe(page.entries[0]!.id);
  const next = (await (await own(`/account/activity?limit=1&before=${page.next_cursor}`)).json()) as AccountActivityPage;
  expect(next.entries).toMatchObject([{ user_id: member.id }]);
  expect(next.entries[0]!.id).not.toBe(page.entries[0]!.id);
  expect(next.next_cursor).toBeNull();
  expect((await request("/account/activity")).status).toBe(401);

  const readAdmin = (cookie: string, hostname = centralHost, query = "") => request(`/admin/activity${query}`, { cookie, hostname });
  expect((await readAdmin(strong.cookie, host)).status).toBe(404);
  expect(await (await readAdmin(member.cookie)).json()).toMatchObject({ code: "UNAUTHORIZED" });
  expect(await (await readAdmin((await createUser("passkey", centralHost)).cookie)).json()).toMatchObject({ code: "NOT_ADMIN" });
  expect(await (await readAdmin(admin.cookie)).json()).toMatchObject({ code: "TWO_FACTOR_REQUIRED" });
  const all = (await (await readAdmin(strong.cookie)).json()) as AccountActivityPage;
  expect(all.entries).toHaveLength(3);
  const filtered = (await (await readAdmin(strong.cookie, centralHost, `?user_id=${admin.id}`)).json()) as AccountActivityPage;
  expect(filtered.entries).toMatchObject([{ user_id: admin.id }]);
});

it("records one activity entry with the actor for a successful server-side admin action", async () => {
  const admin = await createUser("totp", centralHost);
  await db.insert(ostheliaAdmin).values({ userId: admin.id });
  const headers = new Headers({ cookie: admin.cookie, host: centralHost });
  const body = { redirect_uris: ["https://client.test/callback"] };
  const client = await instance.auth.api.adminCreateOAuthClient({ headers, body });
  await instance.auth.api.adminUpdateOAuthClient({ headers, body: { client_id: client.client_id, update: { client_name: "New name" } } });
  await expect(instance.auth.api.adminCreateOAuthClient({ headers: new Headers({ host: centralHost }), body })).rejects.toThrow();
  expect(await db.select().from(accountActivity)).toMatchObject([
    { type: "admin.oauth_client.created", userId: null, actorUserId: admin.id },
    { type: "admin.oauth_client.updated", userId: null, actorUserId: admin.id },
  ]);
});
