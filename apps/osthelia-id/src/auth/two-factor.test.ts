import { randomUUID } from "node:crypto";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { makeSignature, symmetricEncrypt } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.ts";
import type { Db } from "../db/index.ts";
import { account, session as sessionTable, site, twoFactor, user as userTable } from "../db/schema/index.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { loadSites } from "./auth.ts";
import { authMethodFor, isStrongAuth } from "./two-factor.ts";

const host = "gc-stats.test";
const secret = "test-only-secret-0123456789abcdef0123456789";
const password = "correct horse battery staple";
const period = 30_000;

let db: Db;
let drop: () => Promise<void>;
let instance: ReturnType<typeof createApp>;
let siteId: string;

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
    centralUrl: new URL("https://auth.osthelia.test"),
    passkeyRpId: "osthelia.test",
    secret,
    trustedProxies: ["10.0.0.0/8"],
    sendEmail: async () => {},
  });
});

afterAll(() => drop());

afterEach(() => {
  vi.useRealTimers();
});

const context = () => instance.auth.$context;

// Every request comes from its own client, so the 2FA rate limit never bites.
let clients = 0;
const nextClient = () => `198.51.100.${++clients}`;

async function post(path: string, body: unknown, { cookies = {} }: { cookies?: Record<string, string> } = {}) {
  const client = nextClient();
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
  return instance.app.request(
    `https://${host}/o-id${path}`,
    {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", origin: `https://${host}`, "x-forwarded-for": client, ...(cookie && { cookie }) },
    },
    { incoming: { socket: { remoteAddress: "10.0.0.5" } } } as never,
  );
}

const signed = async (value: string) => encodeURIComponent(`${value}.${await makeSignature(value, secret)}`);

/** A user with a password, and a session created outside any sign-in (so with no auth method). */
async function createUser(emailVerified = true) {
  const ctx = await context();
  const [user] = await db
    .insert(userTable)
    .values({ id: randomUUID(), email: `${randomUUID()}@example.test`, name: "Test", emailVerified })
    .returning();
  await db
    .insert(account)
    .values({ id: randomUUID(), userId: user!.id, providerId: "credential", accountId: user!.id, password: await ctx.password.hash(password) });
  const session = await ctx.internalAdapter.createSession(user!.id, false, { siteId });
  return { user: user!, cookies: { "__Host-osthelia.session_token": await signed(session.token) } };
}

/** Turns on TOTP for a new user. Returns the authenticator key and the backup codes. */
async function createUserWithTotp() {
  const { user, cookies } = await createUser();
  const enabled = await post("/two-factor/enable", { password }, { cookies });
  const { totpURI, backupCodes } = (await enabled.json()) as { totpURI: string; backupCodes: string[] };
  const key = base32.decode(new URL(totpURI).searchParams.get("secret")!);
  const confirmed = await post("/two-factor/verify-totp", { code: await code(key) }, { cookies });
  expect(confirmed.status).toBe(200);
  // Later codes in the tests must be newer than the one that confirmed the setup.
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + period });
  return { user, cookies, key, backupCodes };
}

const code = (key: Uint8Array, offset = 0) => createOTP(key).hotp(Math.floor(Date.now() / period) + offset);

/**
 * The state the two-factor plugin leaves after a correct password for a user with 2FA: a challenge and its cookie.
 * Password sign-in isn't turned on yet, so tests start here.
 */
async function startSignIn(userId: string) {
  const ctx = await context();
  const identifier = `2fa-${randomUUID()}`;
  const expiresAt = new Date(Date.now() + 600_000);
  await ctx.internalAdapter.createVerificationValue({ identifier, value: userId, expiresAt });
  await ctx.internalAdapter.createVerificationValue({ identifier: `2fa-attempts-${identifier}`, value: "0", expiresAt });
  return { "__Host-osthelia.two_factor": await signed(identifier) };
}

/** The session cookie a response set, for the next request. Turning 2FA on or off replaces the session. */
function sessionCookieOf(response: Response) {
  const cookie = response.headers.getSetCookie().find((header) => header.startsWith("__Host-osthelia.session_token="))!;
  return { "__Host-osthelia.session_token": cookie.split(";")[0]!.split("=")[1]! };
}

async function sessionOf(response: Response) {
  const { token } = (await response.json()) as { token: string };
  const [row] = await db.select().from(sessionTable).where(eq(sessionTable.token, token));
  return row!;
}

describe("TOTP", () => {
  it("accepts a code once while setting up", async () => {
    const { cookies } = await createUser();
    const { totpURI } = (await (await post("/two-factor/enable", { password }, { cookies })).json()) as { totpURI: string };
    const current = await code(base32.decode(new URL(totpURI).searchParams.get("secret")!));

    const confirmed = await post("/two-factor/verify-totp", { code: current }, { cookies });
    expect(confirmed.status).toBe(200);
    const replayed = await post("/two-factor/verify-totp", { code: current }, { cookies: sessionCookieOf(confirmed) });
    expect(replayed.status).toBe(401);
    expect(await replayed.json()).toMatchObject({ code: "INVALID_CODE" });
  });

  it("signs in with a code once, and never with an older one after it", async () => {
    const { user, key } = await createUserWithTotp();
    const [previous, current] = [await code(key, -1), await code(key)];

    const signedIn = await post("/two-factor/verify-totp", { code: current }, { cookies: await startSignIn(user.id) });
    expect(signedIn.status).toBe(200);
    expect((await sessionOf(signedIn)).authMethod).toBe("totp");

    for (const reused of [current, previous]) {
      const response = await post("/two-factor/verify-totp", { code: reused }, { cookies: await startSignIn(user.id) });
      expect(response.status, reused).toBe(401);
      expect(await response.json()).toMatchObject({ code: "INVALID_CODE" });
    }
    expect((await post("/two-factor/verify-totp", { code: await code(key, 1) }, { cookies: await startSignIn(user.id) })).status).toBe(200);
  });

  it("lets only one of two parallel sign-ins with the same code through", async () => {
    const { user, key } = await createUserWithTotp();
    const current = await code(key);
    const challenges = [await startSignIn(user.id), await startSignIn(user.id)];

    const statuses = await Promise.all(challenges.map(async (cookies) => (await post("/two-factor/verify-totp", { code: current }, { cookies })).status));

    expect(statuses.sort()).toEqual([200, 401]);
  });

  it("protects secrets imported from GC-Stats the same way", async () => {
    const { user } = await createUser();
    const imported = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    const ctx = await context();
    await db.insert(twoFactor).values({
      id: randomUUID(),
      userId: user.id,
      secret: await symmetricEncrypt({ key: ctx.secretConfig, data: `base32:${imported}` }),
      backupCodes: await symmetricEncrypt({ key: ctx.secretConfig, data: "[]" }),
      verified: true,
    });
    await db.update(userTable).set({ twoFactorEnabled: true }).where(eq(userTable.id, user.id));
    const current = await code(base32.decode(imported));

    expect((await post("/two-factor/verify-totp", { code: current }, { cookies: await startSignIn(user.id) })).status).toBe(200);
    expect((await post("/two-factor/verify-totp", { code: current }, { cookies: await startSignIn(user.id) })).status).toBe(401);
  });
});

describe("unconfirmed email", () => {
  it("can't turn on 2FA until the email is confirmed", async () => {
    const { user, cookies } = await createUser(false);
    const refused = await post("/two-factor/enable", { password }, { cookies });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
    expect(await db.select().from(twoFactor).where(eq(twoFactor.userId, user.id))).toEqual([]);

    await db.update(userTable).set({ emailVerified: true }).where(eq(userTable.id, user.id));
    expect((await post("/two-factor/enable", { password }, { cookies })).status).toBe(200);
  });
});

describe("backup codes", () => {
  it("are ten lowercase codes shaped like GC-Stats' codes", async () => {
    const { backupCodes } = await createUserWithTotp();

    expect(backupCodes).toHaveLength(10);
    for (const backupCode of backupCodes) expect(backupCode).toMatch(/^[a-z0-9]{5}-[a-z0-9]{5}$/);
  });

  it("are accepted as typed (case and surrounding spaces ignored) and only once", async () => {
    const { user, backupCodes } = await createUserWithTotp();
    const typed = `  ${backupCodes[0]!.toUpperCase()} `;

    const signedIn = await post("/two-factor/verify-backup-code", { code: typed }, { cookies: await startSignIn(user.id) });
    expect(signedIn.status).toBe(200);
    expect((await sessionOf(signedIn)).authMethod).toBe("backup_code");

    const reused = await post("/two-factor/verify-backup-code", { code: backupCodes[0] }, { cookies: await startSignIn(user.id) });
    expect(reused.status).toBe(401);
    expect(await reused.json()).toMatchObject({ code: "INVALID_BACKUP_CODE" });
    expect((await post("/two-factor/verify-backup-code", { code: backupCodes[1] }, { cookies: await startSignIn(user.id) })).status).toBe(200);
  });
});

describe("2FA or passkey for admins and tool groups", () => {
  it("names the sign-in a session came from", () => {
    expect(authMethodFor("/sign-in/email")).toBe("password");
    expect(authMethodFor("/sign-in/social")).toBe("social");
    expect(authMethodFor("/callback/discord")).toBe("social");
    expect(authMethodFor("/passkey/verify-authentication")).toBe("passkey");
    expect(authMethodFor("/two-factor/verify-totp")).toBe("totp");
    expect(authMethodFor("/two-factor/verify-backup-code")).toBe("backup_code");
    expect(authMethodFor("/change-password")).toBeNull();
  });

  it("counts only passkey, TOTP and backup-code sign-ins", () => {
    // Discord and trusted-device password sign-ins skip the code.
    for (const authMethod of [null, undefined, "password", "social"]) expect(isStrongAuth(authMethod), `${authMethod}`).toBe(false);
    for (const authMethod of ["passkey", "totp", "backup_code"]) expect(isStrongAuth(authMethod), authMethod).toBe(true);
  });

  it("counts a session from a TOTP sign-in", async () => {
    const { user, key } = await createUserWithTotp();

    const signedIn = await post("/two-factor/verify-totp", { code: await code(key) }, { cookies: await startSignIn(user.id) });

    expect(isStrongAuth((await sessionOf(signedIn)).authMethod)).toBe(true);
  });

  it("keeps the session's method when 2FA is turned off and the session is replaced", async () => {
    const { user, key } = await createUserWithTotp();
    const signedIn = await post("/two-factor/verify-totp", { code: await code(key) }, { cookies: await startSignIn(user.id) });

    const disabled = await post("/two-factor/disable", { password }, { cookies: sessionCookieOf(signedIn) });
    expect(disabled.status).toBe(200);
    const token = decodeURIComponent(sessionCookieOf(disabled)["__Host-osthelia.session_token"]).split(".")[0]!;
    const [replaced] = await db.select().from(sessionTable).where(eq(sessionTable.token, token));
    expect(replaced?.authMethod).toBe("totp");
  });
});

describe("accounts without a password", () => {
  async function createSocialUser() {
    const created = await createUser();
    await db.delete(account).where(eq(account.userId, created.user.id));
    return created;
  }

  it("turn on 2FA with a recent sign-in only", async () => {
    const { user, cookies } = await createSocialUser();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * 60 * 60 * 1000 });
    const stale = await post("/two-factor/enable", {}, { cookies });
    expect(await stale.json()).toMatchObject({ code: "SESSION_NOT_FRESH" });
    vi.useRealTimers();

    const enabled = await post("/two-factor/enable", {}, { cookies });
    expect(enabled.status).toBe(200);
    expect(await db.$count(twoFactor, eq(twoFactor.userId, user.id))).toBe(1);
  });

  it("reveal the TOTP secret with a recent sign-in only", async () => {
    const { user, key } = await createUserWithTotp();
    const signedIn = await post("/two-factor/verify-totp", { code: await code(key) }, { cookies: await startSignIn(user.id) });
    const cookies = sessionCookieOf(signedIn);
    await db.delete(account).where(eq(account.userId, user.id));
    expect((await post("/two-factor/get-totp-uri", {}, { cookies })).status).toBe(200);

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * 60 * 60 * 1000 });
    const stale = await post("/two-factor/get-totp-uri", {}, { cookies });
    expect(await stale.json()).toMatchObject({ code: "SESSION_NOT_FRESH" });
  });

  it("is no way around the password of an account that has one", async () => {
    const { cookies } = await createUser();
    expect((await post("/two-factor/enable", {}, { cookies })).status).toBe(400);
  });
});

describe("passkey names", () => {
  it("are limited to 64 characters", async () => {
    const { cookies } = await createUser();
    const refused = await post("/passkey/verify-registration", { response: {}, name: "x".repeat(65) }, { cookies });
    expect(await refused.json()).toMatchObject({ code: "VALIDATION_ERROR" });
  });
});
