import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { LOCALE_HEADER } from "@osthelia/id-contract";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, minimumResponseMs } from "./app.ts";
import { emailRateLimit, loadSites } from "./auth/auth.ts";
import { maxFailedSignIns, maxFailedSignInsPerAccount, signInLockMs } from "./auth/sign-in-lockout.ts";
import type { Db } from "./db/index.ts";
import {
  account,
  accountActivity,
  oauthAccessToken,
  oauthClient,
  oauthRefreshToken,
  passkey,
  session,
  site,
  twoFactor,
  user,
  userSite,
  webhookDelivery,
} from "./db/schema/index.ts";
import { createTestDatabase } from "./db/test-database.ts";
import type { Email } from "./email/send.ts";

// Skip the response floor in this file except when measuring it in timed().
vi.mock("node:timers/promises", { spy: true });
beforeEach(async () => {
  const timers = await vi.importActual<typeof import("node:timers/promises")>("node:timers/promises");
  vi.mocked(sleep)
    .mockClear()
    .mockImplementation((ms, value, options) => (ms === minimumResponseMs ? Promise.resolve(value) : timers.setTimeout(ms, value, options)));
});

const gcStats = "gc-stats.test";
const osthelia = "osthelia.test";
const central = "auth.osthelia.test";
const password = "correct-horse-battery";

const pages = (base: string) => ({ login: `${base}/login`, resetPassword: `${base}/reset-password`, verifyEmail: `${base}/verify-email` });
const testSite = (host: string, slug: string, name: string, extra: Partial<typeof site.$inferInsert>) => ({
  host,
  slug,
  name,
  homeUrl: `https://${host}`,
  pageUrls: pages(`https://${host}`),
  emailFrom: `no-reply@${host}`,
  locales: ["en"],
  defaultLocale: "en",
  allowedRedirectOrigins: [`https://${host}`],
  ...extra,
});

let db: Db;
let drop: () => Promise<void>;
let app: ReturnType<typeof createApp>["app"];
const sent: Email[] = [];

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  await db.insert(site).values([
    testSite(gcStats, "gc-stats", "GC-Stats", {
      pageUrls: pages(`https://${gcStats}/{locale}`),
      locales: ["en", "de", "ar"],
      emailBranding: { accentColor: "#e4ae22" },
    }),
    testSite(osthelia, "osthelia", "Osthelia", {}),
  ]);
  ({ app } = createApp({
    db,
    sites: await loadSites(db),
    centralUrl: new URL(`https://${central}`),
    passkeyRpId: "osthelia.test",
    secret: "test-only-secret-0123456789abcdef0123456789",
    trustedProxies: ["10.0.0.0/8"],
    sendEmail: async (email) => void sent.push(email),
  }));
});

afterAll(() => drop());

// Every request comes from its own client behind the site's rewrite, so rate limits never get in the way.
let clients = 0;
const nextClient = () => `198.18.${Math.floor(++clients / 250)}.${(clients % 250) + 1}`;

function send(host: string, path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const { method = "POST", body, headers = {} } = init;
  return app.request(
    `http://osthelia-id:3000/o-id${path}`,
    {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { "content-type": "application/json", "x-forwarded-host": host, "x-forwarded-for": nextClient(), origin: `https://${host}`, ...headers },
    },
    { incoming: { socket: { remoteAddress: "10.0.0.5" } } } as never,
  );
}

let counter = 0;
const newEmail = () => `user${++counter}@example.com`;
const newUsername = () => `user_${++counter}`;

const register = (host: string, email: string, fields: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  send(host, "/sign-up/email", { body: { name: "Ada", email, password, username: newUsername(), ...fields }, headers });
const signIn = (email: string, withPassword = password, headers: Record<string, string> = {}) =>
  send(gcStats, "/sign-in/email", { body: { email, password: withPassword }, headers });

/** Failed sign-ins from one client, three at a time, each batch past the per-client rate limit. */
async function failFrom(client: string, times: number, attempt: (headers: Record<string, string>) => Response | Promise<Response>) {
  const responses: Response[] = [];
  for (let left = times; left > 0; left -= 3) {
    vi.setSystemTime(Date.now() + 11_000);
    responses.push(...(await Promise.all(Array.from({ length: Math.min(left, 3) }, () => attempt({ "x-forwarded-for": client })))));
  }
  return responses;
}
const sessionCookie = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");

const emailsTo = (address: string) => sent.filter((email) => email.to === address);
const waitForEmails = (address: string, count: number) =>
  vi.waitFor(() => {
    expect(emailsTo(address)).toHaveLength(count);
    return emailsTo(address).at(-1)!;
  });
const linkIn = (email: Email) => new URL(email.text.split("\n").at(-1)!);
const pageOf = (url: URL) => `${url.origin}${url.pathname}`;

/** A new account on GC-Stats, after its confirmation email went out. */
async function registered() {
  const email = newEmail();
  expect((await register(gcStats, email)).status).toBe(200);
  await waitForEmails(email, 1);
  return email;
}

/** An account imported from GC-Stats, still with its bcrypt hash (cost 12, as GC-Stats hashes). */
async function imported(withPassword = password) {
  const id = randomUUID();
  const email = newEmail();
  const username = newUsername();
  await db.insert(user).values({ id, name: "Imported", email, username, displayUsername: username, emailVerified: true });
  await db
    .insert(account)
    .values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await bcrypt.hash(withPassword, 12), updatedAt: new Date() });
  return { id, email };
}

const storedHash = async (userId: string) => (await db.select({ password: account.password }).from(account).where(eq(account.userId, userId)))[0]!.password!;
const userByEmail = async (email: string) => (await db.select().from(user).where(eq(user.email, email)))[0]!;

async function timed(request: () => Response | Promise<Response>) {
  vi.mocked(sleep).mockReset();
  const start = performance.now();
  const response = await request();
  return { response, ms: performance.now() - start, body: await response.json() };
}

describe("registration", () => {
  it("answers without signing in and sends a confirmation link to the site's page", async () => {
    const email = newEmail();
    const response = await register(gcStats, email);
    expect(sleep).toHaveBeenCalledWith(minimumResponseMs);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ token: null });
    expect(sessionCookie(response)).not.toContain("session_token");

    const confirmation = await waitForEmails(email, 1);
    const link = linkIn(confirmation);
    expect(confirmation).toMatchObject({ from: "GC-Stats <no-reply@gc-stats.test>", subject: "Verify your GC-Stats email address" });
    expect(pageOf(link)).toBe("https://gc-stats.test/en/verify-email");

    const verified = await send(gcStats, `/verify-email?token=${link.searchParams.get("token")}`, { method: "GET" });
    expect(verified.status).toBe(200);
    expect((await userByEmail(email)).emailVerified).toBe(true);
  });

  it("answers the same for an email that already has an account, and tells its owner instead", async () => {
    const email = await registered();

    const [again, fresh] = await Promise.all([register(gcStats, email, { password: "another-password" }), register(gcStats, newEmail())]);
    const [againBody, freshBody] = (await Promise.all([again.json(), fresh.json()])) as [{ user: object }, { user: object }];

    expect(again.status).toBe(fresh.status);
    expect(Object.keys(againBody).sort()).toEqual(Object.keys(freshBody).sort());
    expect(Object.keys(againBody.user).sort()).toEqual(Object.keys(freshBody.user).sort());
    expect(againBody).toMatchObject({ token: null, user: { email, emailVerified: false } });
    // Both get a registrant cookie of the same shape.
    const cookieShape = (response: Response) => response.headers.getSetCookie().map((cookie) => cookie.replace(/=[^;]*/, "=…"));
    expect(cookieShape(again)).toEqual(cookieShape(fresh));

    const notice = await waitForEmails(email, 2);
    expect(notice.subject).toBe("You already have an Osthelia account");
    expect(notice.text).toContain("GC-Stats");
    expect(linkIn(notice).href).toBe("https://gc-stats.test/en/login");
    expect(await db.$count(user, eq(user.email, email))).toBe(1);
    expect((await signIn(email)).status).toBe(200);
  });

  it("is limited to 3 a minute per client, since it can email an existing account", async () => {
    const email = await registered();
    const client = nextClient();
    const again = () => register(gcStats, email, {}, { "x-forwarded-for": client });

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const statuses = [];
      for (let i = 0; i < emailRateLimit.max; i++) statuses.push((await again()).status);
      // Past Better Auth's own sign-up window of 10 seconds, still inside the minute.
      vi.setSystemTime(Date.now() + 11_000);
      const limited = await again();

      expect(statuses).toEqual([200, 200, 200]);
      expect(limited.status).toBe(429);
      expect(await limited.json()).toMatchObject({ code: "RATE_LIMITED" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts new accounts without pronouns and doesn't take them at registration", async () => {
    const email = await registered();
    expect((await userByEmail(email)).pronouns).toBeNull();

    const withPronouns = await register(gcStats, newEmail(), { pronouns: "she/her" });
    expect(withPronouns.status).toBe(400);
  });
});

describe("confirmation link", () => {
  /** Opens the link from the account's confirmation email, as the site's page does. */
  const confirm = (email: string, headers: Record<string, string> = {}) =>
    send(gcStats, `/verify-email?token=${linkIn(emailsTo(email)[0]!).searchParams.get("token")}`, { method: "GET", headers });
  const sessionOf = async (cookie: string) => (await send(gcStats, "/get-session", { method: "GET", headers: { cookie } })).json();
  const sessionsOf = async (email: string) => db.$count(session, eq(session.userId, (await userByEmail(email)).id));
  // 2FA on an unconfirmed address is only kept for accounts that were confirmed before (an admin changed the email).
  const enableTwoFactor = (email: string) => db.update(user).set({ twoFactorEnabled: true, emailEverVerified: true }).where(eq(user.email, email));

  it("signs the user in the first time, and only then", async () => {
    const email = await registered();

    const first = await confirm(email);
    expect(await sessionOf(sessionCookie(first))).toMatchObject({ user: { email, emailVerified: true } });

    const again = await confirm(email);
    expect(again.status).toBe(200);
    expect(sessionCookie(again)).not.toContain("session_token");
    expect(await sessionsOf(email)).toBe(1);
  });

  it("confirms an account with 2FA on without signing it in", async () => {
    const email = await registered();
    await enableTwoFactor(email);

    const response = await confirm(email);

    expect(response.status).toBe(200);
    expect((await userByEmail(email)).emailVerified).toBe(true);
    expect(await sessionsOf(email)).toBe(0);
    expect(response.headers.getSetCookie().find((cookie) => cookie.includes("session_token"))).toMatch(/Max-Age=0/i);
  });

  it("keeps the session of a user with 2FA who is already signed in", async () => {
    const email = await registered();
    const cookie = sessionCookie(await signIn(email));
    await enableTwoFactor(email);

    expect((await confirm(email, { cookie })).status).toBe(200);
    expect(await sessionOf(cookie)).toMatchObject({ user: { email, emailVerified: true } });
  });
});

describe("email change", () => {
  const newSession = async (email: string) => sessionCookie(await signIn(email));
  const changeEmail = (cookie: string, newEmail: string) =>
    send(gcStats, "/change-email", { body: { newEmail, password, callbackURL: "/settings" }, headers: { cookie } });
  const openLink = (email: Email, headers: Record<string, string> = {}) =>
    send(gcStats, `/verify-email?token=${linkIn(email).searchParams.get("token")}`, { method: "GET", headers });
  const sessionIds = async (userId: string) => (await db.select({ id: session.id }).from(session).where(eq(session.userId, userId))).map(({ id }) => id);
  /** A confirmed account, signed in twice. */
  async function confirmedAccount() {
    const email = await registered();
    await db.update(user).set({ emailVerified: true, emailEverVerified: true }).where(eq(user.email, email));
    const { id } = await userByEmail(email);
    return { id, email, cookie: await newSession(email), other: await newSession(email) };
  }

  it("sends a link to the new address, and changes it only once the link is opened", async () => {
    const { id, email, cookie, other } = await confirmedAccount();
    const next = newEmail();

    const requested = await changeEmail(cookie, next);
    expect(requested.status, await requested.clone().text()).toBe(200);
    // The current address approves first; only then does the new one get its link.
    const approval = await waitForEmails(email, 2);
    expect(approval.subject).toBe("Approve the new email address of your GC-Stats account");
    expect(approval.text).toContain(next);
    expect(emailsTo(next)).toEqual([]);
    expect((await openLink(approval, { cookie })).status).toBe(200);
    expect((await userByEmail(email)).id).toBe(id);
    const confirmation = await waitForEmails(next, 1);
    expect(confirmation).toMatchObject({ from: "GC-Stats <no-reply@gc-stats.test>", subject: "Confirm your new GC-Stats email address" });
    expect(pageOf(linkIn(confirmation))).toBe("https://gc-stats.test/en/verify-email");

    expect((await openLink(confirmation, { cookie })).status).toBe(200);
    expect(await userByEmail(next)).toMatchObject({ id, emailVerified: true, emailEverVerified: true });

    // The browser that opened the link stays signed in; every other session ends.
    expect(await sessionIds(id)).toHaveLength(1);
    expect(await (await send(gcStats, "/get-session", { method: "GET", headers: { cookie } })).json()).toMatchObject({ user: { email: next } });
    expect(await (await send(gcStats, "/get-session", { method: "GET", headers: { cookie: other } })).json()).toBeNull();

    const notice = await waitForEmails(email, 3);
    expect(notice).toMatchObject({ from: "GC-Stats <no-reply@gc-stats.test>", subject: "The email address of your GC-Stats account was changed" });
    expect(linkIn(notice).href).toBe("https://gc-stats.test/en/login");
    expect(await db.select({ type: accountActivity.type }).from(accountActivity).where(eq(accountActivity.userId, id))).toContainEqual({
      type: "email.changed",
    });

    expect((await signIn(next)).status).toBe(200);
    expect((await signIn(email)).status).toBe(401);
  });

  it("asks for the password or a code before sending anything", async () => {
    const { email, cookie } = await confirmedAccount();
    const request = (body: object) => send(gcStats, "/change-email", { body: { newEmail: newEmail(), ...body }, headers: { cookie } });

    expect(await (await request({})).json()).toMatchObject({ code: "REAUTHENTICATION_REQUIRED" });
    expect(await (await request({ password: "wrong-password" })).json()).toMatchObject({ code: "INVALID_PASSWORD" });
    expect(emailsTo(email)).toHaveLength(1);
  });

  it("ends every session when the link is opened without one", async () => {
    const { id, email, cookie } = await confirmedAccount();
    const next = newEmail();
    await changeEmail(cookie, next);
    await openLink(await waitForEmails(email, 2));

    expect((await openLink(await waitForEmails(next, 1))).status).toBe(200);
    expect((await userByEmail(next)).id).toBe(id);
    expect(await sessionIds(id)).toEqual([]);
  });

  it("answers the same for an address that has an account, and emails nobody", async () => {
    const { email, cookie } = await confirmedAccount();
    const taken = await registered();

    vi.mocked(sleep).mockClear();
    const response = await changeEmail(cookie, taken);
    expect(sleep).toHaveBeenCalledWith(minimumResponseMs);
    expect(response.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(emailsTo(taken)).toHaveLength(1);
    expect(emailsTo(email)).toHaveLength(1);
  });

  it("keeps an unconfirmed account unconfirmed", async () => {
    const email = await registered();
    const { id } = await userByEmail(email);
    const next = newEmail();

    await changeEmail(await newSession(email), next);
    const confirmation = await waitForEmails(next, 1);
    expect(confirmation.subject).toBe("Confirm your new GC-Stats email address");
    expect((await openLink(confirmation)).status).toBe(200);
    expect(await userByEmail(next)).toMatchObject({ id, emailVerified: false, emailEverVerified: false });
  });

  it("is limited to 3 a minute per client, since it emails the address it is given", async () => {
    const { cookie } = await confirmedAccount();
    const client = nextClient();
    const again = () => send(gcStats, "/change-email", { body: { newEmail: newEmail(), password }, headers: { cookie, "x-forwarded-for": client } });

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const statuses = [];
      for (let i = 0; i < emailRateLimit.max; i++) statuses.push((await again()).status);
      vi.setSystemTime(Date.now() + 11_000);
      const limited = await again();

      expect(statuses).toEqual([200, 200, 200]);
      expect(limited.status).toBe(429);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("accounts whose email was never confirmed", () => {
  let webhookSiteId: string;
  beforeAll(async () => {
    const [row] = await db
      .insert(site)
      .values({
        ...testSite("webhooks.test", "webhooks", "Webhooks", {}),
        webhookUrl: "https://webhooks.test/hook",
        webhookSecret: "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=",
      })
      .returning({ id: site.id });
    webhookSiteId = row!.id;
    await db.insert(oauthClient).values({ id: randomUUID(), clientId: "planted-client", redirectUris: ["https://app.test/callback"] });
  });

  /** What someone who registered the address could have added while it was unconfirmed. */
  async function plant(email: string) {
    const { id } = await userByEmail(email);
    const linked = randomUUID();
    await db.insert(userSite).values({ userId: id, siteId: webhookSiteId });
    await db
      .insert(passkey)
      .values({ id: randomUUID(), userId: id, publicKey: "key", credentialID: randomUUID(), counter: 0, deviceType: "singleDevice", backedUp: false });
    await db.insert(account).values({ id: linked, userId: id, providerId: "discord", accountId: randomUUID(), providerUsername: "planted" });
    await db
      .update(user)
      .set({ twoFactorEnabled: true, image: "https://cdn.discordapp.com/avatars/1/planted.png", imageAccountId: linked })
      .where(eq(user.id, id));
    await db.insert(twoFactor).values({ id: randomUUID(), userId: id, secret: "secret", backupCodes: "codes" });
    const now = new Date();
    const later = new Date(Date.now() + 3_600_000);
    const tokens = { clientId: "planted-client", userId: id, scopes: ["openid"], createdAt: now, expiresAt: later };
    const [refresh] = await db
      .insert(oauthRefreshToken)
      .values({ id: randomUUID(), token: randomUUID(), ...tokens })
      .returning();
    await db.insert(oauthAccessToken).values({ id: randomUUID(), token: randomUUID(), refreshId: refresh!.id, ...tokens });
    return id;
  }

  async function leftOver(id: string) {
    const [row] = await db.select().from(user).where(eq(user.id, id));
    return {
      twoFactorEnabled: row!.twoFactorEnabled,
      image: row!.image,
      passkeys: await db.$count(passkey, eq(passkey.userId, id)),
      accounts: await db.$count(account, eq(account.userId, id)),
      twoFactor: await db.$count(twoFactor, eq(twoFactor.userId, id)),
      refreshTokens: await db.$count(oauthRefreshToken, eq(oauthRefreshToken.userId, id)),
      accessTokens: await db.$count(oauthAccessToken, eq(oauthAccessToken.userId, id)),
    };
  }
  // Nothing the registrant added remains: not even the password, unless the owner just set it or is the registrant.
  const cleared = { twoFactorEnabled: false, image: null, passkeys: 0, accounts: 0, twoFactor: 0, refreshTokens: 0, accessTokens: 0 };
  const clearedButPassword = { ...cleared, accounts: 1 };
  const planted = { twoFactorEnabled: true, passkeys: 1, accounts: 2, twoFactor: 1, refreshTokens: 1, accessTokens: 1 };

  const confirm = (email: string, headers: Record<string, string> = {}) =>
    send(gcStats, `/verify-email?token=${linkIn(emailsTo(email)[0]!).searchParams.get("token")}`, { method: "GET", headers });

  it.each([
    ["/revoke-sessions", {}],
    ["/revoke-other-sessions", {}],
    ["/account/sessions/revoke", { all: true }],
    ["/change-password", { currentPassword: password, newPassword: "a-new-password", revokeOtherSessions: true }],
  ])("ends the OAuth tokens with the sessions on %s", async (path, body) => {
    const email = await registered();
    await db.update(user).set({ emailVerified: true, emailEverVerified: true }).where(eq(user.email, email));
    const cookie = sessionCookie(await signIn(email));
    await signIn(email);
    const id = await plant(email);
    await db.update(user).set({ twoFactorEnabled: false }).where(eq(user.id, id));

    expect((await send(gcStats, path, { body, headers: { cookie } })).status).toBe(200);
    expect(await leftOver(id)).toMatchObject({ refreshTokens: 0, accessTokens: 0 });
  });

  it("lose what was added before, and every session, when the owner confirms the address", async () => {
    const email = await registered();
    const other = sessionCookie(await signIn(email));
    const id = await plant(email);

    const confirmed = await confirm(email);

    expect(confirmed.status).toBe(200);
    expect(await leftOver(id)).toEqual(cleared);
    expect(await (await send(gcStats, "/get-session", { method: "GET", headers: { cookie: other } })).json()).toBeNull();
    // Whoever registered the address can't sign in with the password they chose.
    expect((await signIn(email)).status).toBe(401);
    // The owner is signed in: the 2FA that would have stopped it is gone.
    const owner = await send(gcStats, "/get-session", { method: "GET", headers: { cookie: sessionCookie(confirmed) } });
    expect(await owner.json()).toMatchObject({ user: { id, emailVerified: true } });
    expect(await userByEmail(email)).toMatchObject({ emailVerified: true, emailEverVerified: true });

    expect((await db.select().from(accountActivity).where(eq(accountActivity.userId, id))).map(({ type }) => type).sort()).toEqual(
      expect.arrayContaining(["account.unlinked", "two_factor.disabled"]),
    );
    const events = (await db.select().from(webhookDelivery).where(eq(webhookDelivery.siteId, webhookSiteId))).filter(
      ({ payload }) =>
        (payload as { data: { user?: { id: string }; user_id?: string } }).data.user?.id === id ||
        (payload as { data: { user_id?: string } }).data.user_id === id,
    );
    expect(events.map(({ event }) => event)).toEqual(expect.arrayContaining(["sessions.revoked", "account.unlinked", "user.updated"]));
    expect(events.find(({ event }) => event === "account.unlinked")!.payload).toMatchObject({
      data: { user: { id, linked_accounts: [] }, account: { provider: "discord", username: "planted" } },
    });
  });

  it("keep the password when the address is confirmed in the browser that registered it", async () => {
    const email = newEmail();
    const registration = await register(gcStats, email);
    await waitForEmails(email, 1);
    const id = await plant(email);

    expect((await confirm(email, { cookie: sessionCookie(registration) })).status).toBe(200);

    expect(await leftOver(id)).toEqual(clearedButPassword);
    expect((await signIn(email)).status).toBe(200);
  });

  it("drop the password when a browser that registered the address after it was taken confirms", async () => {
    const email = await registered();
    // The owner tries to register too, and gets a registrant cookie that matches no account.
    const again = await register(gcStats, email, { password: "another-password" });
    expect(sessionCookie(again)).toContain("registrant=");

    expect((await confirm(email, { cookie: sessionCookie(again) })).status).toBe(200);
    expect((await signIn(email)).status).toBe(401);
  });

  it("lose what was added before when the owner resets the password", async () => {
    const email = await registered();
    const id = await plant(email);

    await send(gcStats, "/request-password-reset", { body: { email } });
    const token = linkIn(await waitForEmails(email, 2)).searchParams.get("token");
    expect((await send(gcStats, "/reset-password", { body: { token, newPassword: "the-owners-password" } })).status).toBe(200);

    expect(await leftOver(id)).toEqual(clearedButPassword);
    const events = await db.select().from(webhookDelivery).where(eq(webhookDelivery.siteId, webhookSiteId));
    const ended = events.filter(({ event, payload }) => event === "sessions.revoked" && (payload as { data: { user_id?: string } }).data.user_id === id);
    expect(ended).toHaveLength(1);
    expect((await signIn(email, "the-owners-password")).status).toBe(200);
    // A reset doesn't confirm the address, so nothing can be added until it is.
    expect(await userByEmail(email)).toMatchObject({ emailVerified: false, emailEverVerified: false });
  });

  it.each([
    ["without a session", false],
    ["with sessions", true],
  ])("tells the sites once about a password reset %s", async (_, signedIn) => {
    const email = await registered();
    await db.update(user).set({ emailVerified: true, emailEverVerified: true }).where(eq(user.email, email));
    const { id } = await userByEmail(email);
    await db.insert(userSite).values({ userId: id, siteId: webhookSiteId });
    if (signedIn) {
      await signIn(email);
      await signIn(email);
    }
    await db.delete(webhookDelivery);

    await send(gcStats, "/request-password-reset", { body: { email } });
    const token = linkIn(await waitForEmails(email, 2)).searchParams.get("token");
    expect((await send(gcStats, "/reset-password", { body: { token, newPassword: "the-owners-password" } })).status).toBe(200);

    const events = await db.select().from(webhookDelivery).where(eq(webhookDelivery.siteId, webhookSiteId));
    expect(events.filter(({ event }) => event === "sessions.revoked")).toHaveLength(1);
  });

  it("are the only ones: an account confirmed before, or marked so at import, keeps everything", async () => {
    // An admin changed the address of a confirmed account.
    const changed = await registered();
    const changedId = await plant(changed);
    await db.update(user).set({ emailEverVerified: true }).where(eq(user.id, changedId));
    expect((await confirm(changed)).status).toBe(200);
    expect(await leftOver(changedId)).toMatchObject(planted);

    // An imported GC-Stats account with an unconfirmed address.
    const { id, email } = await imported();
    await db.update(user).set({ emailVerified: false, emailEverVerified: true }).where(eq(user.id, id));
    await plant(email);
    await send(gcStats, "/request-password-reset", { body: { email } });
    const token = linkIn(await waitForEmails(email, 1)).searchParams.get("token");
    expect((await send(gcStats, "/reset-password", { body: { token, newPassword: "the-owners-password" } })).status).toBe(200);
    // Everything stays, except the OAuth tokens, which a reset always ends.
    expect(await leftOver(id)).toMatchObject({ ...planted, refreshTokens: 0, accessTokens: 0 });
  });
});

describe("usernames", () => {
  it.each([
    ["missing", undefined, "MISSING_FIELD"],
    ["empty", "   ", "MISSING_FIELD"],
    ["too short", "ab", "USERNAME_TOO_SHORT"],
    ["too long", "a".repeat(33), "USERNAME_TOO_LONG"],
    ["with a space", "two words", "INVALID_USERNAME"],
    ["with other letters", "ümlaut", "INVALID_USERNAME"],
  ])("refuse one %s", async (_, username, code) => {
    const response = await register(gcStats, newEmail(), { username });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code });
  });

  it("take letters, digits, _ and -, from 3 to 32 characters, trimmed, and are stored lowercased beside the typed form", async () => {
    const short = `A_${counter++ % 10}`;
    const long = `Az09_-${randomUUID().replaceAll("-", "").slice(0, 26)}`;
    for (const username of [` ${short} `, long]) {
      const email = newEmail();
      expect((await register(gcStats, email, { username })).status, username).toBe(200);
      expect(await userByEmail(email), username).toMatchObject({ username: username.trim().toLowerCase(), displayUsername: username.trim() });
    }
  });

  it("are shown as typed in the session and in every answer with a user", async () => {
    const userOf = async (response: Response) => ((await response.json()) as { user: unknown }).user;
    const email = newEmail();
    const username = `Shown_${counter++}`;
    const registration = await register(gcStats, email, { username, displayUsername: "something-else" });
    expect(await userOf(registration)).toMatchObject({ username, displayUsername: username });
    const signedIn = await signIn(email);
    expect(await userOf(signedIn)).toMatchObject({ username, displayUsername: username });
    const cookie = sessionCookie(signedIn);
    const byName = await send(gcStats, "/sign-in/username", { body: { username: username.toLowerCase(), password } });
    expect(await userOf(byName)).toMatchObject({ username, displayUsername: username });

    const current = await send(gcStats, "/get-session", { method: "GET", headers: { cookie } });
    expect(await userOf(current)).toMatchObject({ username, displayUsername: username });
    const changed = await send(gcStats, "/change-password", { body: { currentPassword: password, newPassword: "another-long-password" }, headers: { cookie } });
    expect(await userOf(changed)).toMatchObject({ username, displayUsername: username });
  });

  it("are unique whatever their case", async () => {
    const username = `Case_${counter++}`;
    expect((await register(gcStats, newEmail(), { username })).status).toBe(200);

    for (const variant of [username, username.toLowerCase(), username.toUpperCase()]) {
      const taken = await register(gcStats, newEmail(), { username: variant });
      expect(taken.status, variant).toBe(422);
      expect(await taken.json()).toMatchObject({ code: "USERNAME_IS_ALREADY_TAKEN" });
    }
  });

  it("can be checked before registering, whatever their case, with the same rules", async () => {
    const username = `Check_${counter++}`;
    const available = (name: string) => send(gcStats, "/is-username-available", { body: { username: name } });
    expect(await (await available(username)).json()).toEqual({ available: true });

    expect((await register(gcStats, newEmail(), { username })).status).toBe(200);
    for (const variant of [username, username.toUpperCase(), ` ${username.toLowerCase()} `]) {
      expect(await (await available(variant)).json(), variant).toEqual({ available: false });
    }
    for (const [name, code] of [
      ["ab", "USERNAME_TOO_SHORT"],
      ["a".repeat(33), "USERNAME_TOO_LONG"],
      ["dot.ted", "INVALID_USERNAME"],
    ]) {
      const refused = await available(name!);
      expect(refused.status, name).toBe(422);
      expect(await refused.json(), name).toMatchObject({ code });
    }
  });

  it("answer a taken username the same whether the email has an account or not", async () => {
    const email = await registered();
    const { username } = await userByEmail(email);

    const [known, unknown] = await Promise.all([register(gcStats, email, { username }), register(gcStats, newEmail(), { username })]);

    expect(known.status).toBe(unknown.status);
    expect(await known.json()).toEqual(await unknown.json());
  });

  it("are checked on profile updates too", async () => {
    const email = await registered();
    const other = await userByEmail(await registered());
    const cookie = sessionCookie(await signIn(email));
    const update = (username: string) => send(gcStats, "/update-user", { body: { username }, headers: { cookie } });

    expect(await (await update("ab")).json()).toMatchObject({ code: "USERNAME_TOO_SHORT" });
    const taken = await update(other.username!);
    expect(taken.status).toBe(422);
    expect(await taken.json()).toMatchObject({ code: "USERNAME_IS_ALREADY_TAKEN", message: "Username is already taken" });
    expect(await (await update(other.username!.toUpperCase())).json()).toMatchObject({ code: "USERNAME_IS_ALREADY_TAKEN" });
    expect((await update((await userByEmail(email)).username!)).status).toBe(200);
    expect((await update((await userByEmail(email)).username!.toUpperCase())).status).toBe(200);
    expect((await update("Renamed_ok")).status).toBe(200);
    expect(await userByEmail(email)).toMatchObject({ username: "renamed_ok", displayUsername: "Renamed_ok" });
    // Only ever set from the username.
    await send(gcStats, "/update-user", { body: { displayUsername: "Other" }, headers: { cookie } });
    expect((await userByEmail(email)).displayUsername).toBe("Renamed_ok");
    expect(await (await update("")).json()).toMatchObject({ code: "MISSING_FIELD" });
  });
});

describe("username sign-in", () => {
  const signInByName = (username: string, withPassword = password, headers: Record<string, string> = {}) =>
    send(gcStats, "/sign-in/username", { body: { username, password: withPassword }, headers });
  const usernameOf = async (email: string) => (await userByEmail(email)).displayUsername!;

  it("works whatever the case, like an email sign-in on the site's host", async () => {
    const email = await registered();
    const { id } = await userByEmail(email);
    const username = await usernameOf(email);

    const response = await signInByName(` ${username.toUpperCase()} `);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ token: expect.any(String), user: { email } });
    const [created] = await db.select().from(session).where(eq(session.userId, id));
    expect(created).toMatchObject({ authMethod: "password", siteId: expect.any(String) });
    expect(created!.siteId).toBe((await db.select({ id: site.id }).from(site).where(eq(site.host, gcStats)))[0]!.id);
    expect(await db.select({ type: accountActivity.type }).from(accountActivity).where(eq(accountActivity.userId, id))).toEqual([{ type: "login" }]);
  });

  it("answers an unknown username and a wrong password alike, logs the failure and waits for the floor", async () => {
    const email = await registered();
    const { id } = await userByEmail(email);

    const attempts = [];
    for (const username of [newUsername(), await usernameOf(email)]) attempts.push(await timed(() => signInByName(username, "wrong-password")));
    for (const { response, body, ms } of attempts) {
      expect(response.status).toBe(401);
      expect(body).toEqual(attempts[0]!.body);
      expect(ms).toBeGreaterThanOrEqual(minimumResponseMs - 1);
    }
    expect(attempts[0]!.body).toMatchObject({ code: "INVALID_USERNAME_OR_PASSWORD" });
    expect(await db.select({ type: accountActivity.type }).from(accountActivity).where(eq(accountActivity.userId, id))).toEqual([{ type: "login.failed" }]);
  });

  it("asks for the second factor when 2FA is on", async () => {
    const email = await registered();
    await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.email, email));

    const response = await signInByName(await usernameOf(email));
    expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
    expect(await db.$count(session, eq(session.userId, (await userByEmail(email)).id))).toBe(0);
  });

  it("shares the lockout with the email sign-in of the same account", async () => {
    const email = await registered();
    const username = await usernameOf(email);
    const client = nextClient();
    const from = { "x-forwarded-for": client };
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await failFrom(client, maxFailedSignIns / 2, (headers) => signIn(email, "wrong-password", headers));
      await failFrom(client, maxFailedSignIns / 2, (headers) => signInByName(username, "wrong-password", headers));
      vi.setSystemTime(Date.now() + 11_000);

      for (const locked of [await signInByName(username, password, from), await signIn(email, password, from)]) {
        expect(locked.status).toBe(429);
        expect(await locked.json()).toMatchObject({ code: "RATE_LIMITED" });
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("locks a username nobody has the same way", async () => {
    const unknown = newUsername();
    const client = nextClient();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await failFrom(client, maxFailedSignIns, (headers) => signInByName(unknown, "wrong-password", headers));
      vi.setSystemTime(Date.now() + 11_000);
      expect((await signInByName(unknown, password, { "x-forwarded-for": client })).status).toBe(429);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("sign-in", () => {
  it("works before the email is confirmed", async () => {
    const response = await signIn(await registered());

    expect(response.status).toBe(200);
    expect(sessionCookie(response)).toContain("__Host-osthelia.session_token=");
  });

  it("answers an unknown email, a wrong password and a wrong password for an imported account alike, no sooner than the floor", async () => {
    const known = await registered();
    const legacy = await imported();
    const originalHash = await storedHash(legacy.id);

    const attempts = [];
    for (const email of [newEmail(), known, legacy.email]) attempts.push(await timed(() => signIn(email, "wrong-password")));

    for (const { response, body, ms } of attempts) {
      expect(response.status).toBe(401);
      expect(body).toEqual(attempts[0]!.body);
      expect(ms).toBeGreaterThanOrEqual(minimumResponseMs - 1);
    }
    expect(attempts[0]!.body).toMatchObject({ code: "INVALID_EMAIL_OR_PASSWORD" });
    expect(await storedHash(legacy.id)).toBe(originalHash);
    const durations = attempts.map(({ ms }) => ms);
    expect(Math.max(...durations) - Math.min(...durations)).toBeLessThan(100);
  });
});

describe("sign-in lockout", () => {
  let client: string;
  beforeEach(() => {
    client = nextClient();
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => vi.useRealTimers());

  const fail = (email: string, times: number) => failFrom(client, times, (headers) => signIn(email, "wrong-password", headers));
  /** A sign-in with the right password from the failing client, past its rate limit. */
  const retry = (email: string) => {
    vi.setSystemTime(Date.now() + 11_000);
    return signIn(email, password, { "x-forwarded-for": client });
  };

  it("locks known and unknown addresses alike after 10 failures, ignoring email case", async () => {
    const email = await registered();
    const failures = [...(await fail(email.toUpperCase(), maxFailedSignIns / 2)), ...(await fail(email, maxFailedSignIns / 2))];

    expect(failures.map((response) => response.status)).toEqual(Array(maxFailedSignIns).fill(401));
    const locked = await retry(email);
    expect(locked.status).toBe(429);
    const body = await locked.json();
    expect(body).toMatchObject({ code: "RATE_LIMITED" });
    expect(Number(locked.headers.get("x-retry-after"))).toBeGreaterThan(signInLockMs / 1000 - 60);
    expect(sessionCookie(locked)).not.toContain("session_token");

    const unknown = newEmail();
    await fail(unknown, maxFailedSignIns);
    const lockedUnknown = await retry(unknown);
    expect(lockedUnknown.status).toBe(locked.status);
    expect(await lockedUnknown.json()).toEqual(body);
  });

  it("locks only the client that fails, until the failures of all clients reach the account's limit", async () => {
    const email = await registered();

    await fail(email, maxFailedSignIns);
    expect((await retry(email)).status).toBe(429);
    expect((await signIn(email)).status).toBe(200);

    const spread = () => signIn(email, "wrong-password");
    await Promise.all(Array.from({ length: maxFailedSignInsPerAccount }, spread));
    expect((await signIn(email)).status).toBe(429);
    // Over a hundred password hashes, too slow for the default timeout on CI.
  }, 30_000);

  it("is not extended by the attempts it refuses", async () => {
    const email = await registered();

    await fail(email, maxFailedSignIns);
    vi.setSystemTime(Date.now() + signInLockMs - 60_000);
    expect((await retry(email)).status).toBe(429);
    vi.setSystemTime(Date.now() + 60_000);
    expect((await retry(email)).status).toBe(200);
  });

  it("starts over after a successful sign-in", async () => {
    const email = await registered();

    await fail(email, maxFailedSignIns - 1);
    expect((await retry(email)).status).toBe(200);
    await fail(email, maxFailedSignIns - 1);
    expect((await retry(email)).status).toBe(200);
  });

  it("ends 15 minutes after the last failure, and doesn't add up failures that far apart", async () => {
    const email = await registered();

    await fail(email, maxFailedSignIns);
    expect((await retry(email)).status).toBe(429);
    vi.setSystemTime(Date.now() + signInLockMs + 1000);
    expect((await retry(email)).status).toBe(200);

    await fail(email, maxFailedSignIns - 1);
    vi.setSystemTime(Date.now() + signInLockMs + 1000);
    await fail(email, 1);
    expect((await retry(email)).status).toBe(200);
  });
});

describe("imported bcrypt passwords", () => {
  it("sign in, and are replaced with Better Auth's own hash", async () => {
    const { id, email } = await imported();
    const before = await storedHash(id);

    expect((await signIn(email)).status).toBe(200);

    const after = await storedHash(id);
    expect(after).not.toBe(before);
    expect(after).not.toMatch(/^\$2/);
    expect((await signIn(email)).status).toBe(200);
  });

  it("are replaced at the password step, before the second factor", async () => {
    const { id, email } = await imported();
    await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, id));

    const response = await signIn(email);

    expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
    expect(await storedHash(id)).not.toMatch(/^\$2/);
  });

  it("are replaced on any other password check too", async () => {
    const { id, email } = await imported();
    const cookie = sessionCookie(await signIn(email));
    const bcryptHash = await bcrypt.hash(password, 4);
    await db.update(account).set({ password: bcryptHash }).where(eq(account.userId, id));

    const response = await send(gcStats, "/two-factor/enable", { body: { password }, headers: { cookie } });

    expect(response.status).toBe(200);
    expect(await storedHash(id)).not.toMatch(/^\$2/);
  });
});

describe("password reset", () => {
  it("answers the same for an unknown email, sends nothing for it, and takes as long", async () => {
    const known = await registered();
    const unknown = newEmail();

    const [forKnown, forUnknown] = await Promise.all([
      timed(() => send(gcStats, "/request-password-reset", { body: { email: known } })),
      timed(() => send(gcStats, "/request-password-reset", { body: { email: unknown } })),
    ]);

    expect(forKnown.response.status).toBe(forUnknown.response.status);
    expect(forKnown.body).toEqual(forUnknown.body);
    for (const { ms } of [forKnown, forUnknown]) expect(ms).toBeGreaterThanOrEqual(minimumResponseMs - 1);
    await waitForEmails(known, 2);
    expect(emailsTo(unknown)).toEqual([]);
  });

  it("links to the site's page in the user's language, sets the new password and signs out everywhere", async () => {
    const email = await registered();
    const cookie = sessionCookie(await signIn(email));

    await send(gcStats, "/request-password-reset", { body: { email }, headers: { "accept-language": "fr;q=0.9, de-AT, en;q=0.5" } });
    const reset = await waitForEmails(email, 2);
    const link = linkIn(reset);

    expect(reset.subject).toBe("Setzen Sie Ihr GC-Stats-Passwort zurück");
    expect(pageOf(link)).toBe("https://gc-stats.test/de/reset-password");

    const newPassword = "a-brand-new-password";
    expect((await send(gcStats, "/reset-password", { body: { token: link.searchParams.get("token"), newPassword } })).status).toBe(200);
    expect(await (await send(gcStats, "/get-session", { method: "GET", headers: { cookie } })).json()).toBeNull();
    expect((await signIn(email, newPassword)).status).toBe(200);
    expect((await signIn(email)).status).toBe(401);
  });
});

describe("emails per site", () => {
  it("come from the site the request came in on, with its links and branding", async () => {
    const [onGcStats, onOsthelia] = [newEmail(), newEmail()];
    await Promise.all([register(gcStats, onGcStats), register(osthelia, onOsthelia)]);

    const [gcStatsEmail, ostheliaEmail] = await Promise.all([waitForEmails(onGcStats, 1), waitForEmails(onOsthelia, 1)]);
    expect(gcStatsEmail.html).toContain("#e4ae22");
    expect(ostheliaEmail).toMatchObject({ from: "Osthelia <no-reply@osthelia.test>", subject: "Verify your Osthelia email address" });
    expect(pageOf(linkIn(ostheliaEmail))).toBe("https://osthelia.test/verify-email");
    expect(ostheliaEmail.html).not.toContain("#e4ae22");
  });

  it("use the Osthelia site on the central host", async () => {
    const email = newEmail();
    await register(central, email);

    const confirmation = await waitForEmails(email, 1);
    expect(confirmation.from).toBe("Osthelia <no-reply@osthelia.test>");
    expect(pageOf(linkIn(confirmation))).toBe("https://osthelia.test/verify-email");
  });

  it("use the language of the site's locale header before Accept-Language", async () => {
    const email = newEmail();
    await register(gcStats, email, {}, { [LOCALE_HEADER]: "de", "accept-language": "fr" });

    const confirmation = await waitForEmails(email, 1);
    expect(confirmation.subject).toBe("Bestätigen Sie Ihre GC-Stats-E-Mail-Adresse");
    expect(confirmation.html).toContain('<html lang="de" dir="ltr">');
    expect(pageOf(linkIn(confirmation))).toBe("https://gc-stats.test/de/verify-email");
  });

  it("ignore a locale header the site doesn't offer, and fall back to Accept-Language", async () => {
    const email = newEmail();
    await register(gcStats, email, {}, { [LOCALE_HEADER]: "fr", "accept-language": "de" });
    expect(pageOf(linkIn(await waitForEmails(email, 1)))).toBe("https://gc-stats.test/de/verify-email");
  });

  it("set lang and dir=rtl on right-to-left languages", async () => {
    const email = newEmail();
    await register(gcStats, email, {}, { [LOCALE_HEADER]: "ar" });

    const confirmation = await waitForEmails(email, 1);
    expect(confirmation.html).toContain('<html lang="ar" dir="rtl">');
    expect(confirmation.subject).toContain("GC-Stats");
    expect(pageOf(linkIn(confirmation))).toBe("https://gc-stats.test/ar/verify-email");
  });

  it("fall back to the site's default locale", async () => {
    const email = newEmail();
    await register(gcStats, email, {}, { "accept-language": "fr" });
    expect(pageOf(linkIn(await waitForEmails(email, 1)))).toBe("https://gc-stats.test/en/verify-email");
  });

  it("send the existing-account notice in the chosen language", async () => {
    const email = newEmail();
    await register(gcStats, email);
    await register(gcStats, email, {}, { [LOCALE_HEADER]: "de" });

    const notice = await waitForEmails(email, 2);
    expect(notice.subject).toBe("Sie haben bereits ein Osthelia-Konto");
    expect(linkIn(notice).href).toBe("https://gc-stats.test/de/login");
  });
});
