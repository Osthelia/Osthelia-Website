import { randomUUID } from "node:crypto";
import { APIError } from "better-auth/api";
import { hashPassword, makeSignature } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createApp } from "../app.ts";
import type { PictureService } from "../profile/pictures.ts";
import type { Db } from "../db/index.ts";
import { account, accountActivity, rateLimit, session, site as siteTable, user, userSite, webhookDelivery } from "../db/schema/index.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { pendingImports, type SocialCredentials } from "./social.ts";
import { clearNeverVerifiedAccount } from "./unverified-email.ts";

const site = "https://gc-stats.test";
const siteId = "site-id";
const central = "https://auth.osthelia.test";
const secret = "test-only-secret-0123456789abcdef0123456789";
const localPassword = "correct-horse-battery";
const credentials = { clientId: "test-client", clientSecret: "test-secret" };
let db: Db;
let drop: () => Promise<void>;
let app: ReturnType<typeof createApp>["app"];
let auth: ReturnType<typeof createApp>["auth"];

// Stands for the moderated copy: the same path on our own host.
const copyOf = (source: string) => source.replace("cdn.discordapp.com", "cdn.osthelia.test");
const refused = new Set<string>();
const removed: string[] = [];
const imports: string[] = [];
const pictures: PictureService = {
  publish: async () => "https://cdn.osthelia.test/upload.webp",
  importedUrl: (_userId, source) => copyOf(source),
  importFrom: async (_userId, source) => {
    imports.push(source);
    if (refused.has(source)) throw new APIError("UNPROCESSABLE_ENTITY", { code: "PICTURE_REFUSED" });
    return copyOf(source);
  },
  remove: async (url) => {
    if (url) removed.push(url);
  },
};

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  ({ app, auth } = createApp({
    db,
    sites: [
      {
        id: siteId,
        host: new URL(site).host,
        slug: "site",
        name: "Site",
        homeUrl: site,
        pageUrls: {},
        emailFrom: `no-reply@${new URL(site).hostname}`,
        emailBranding: {},
        locales: ["en"],
        defaultLocale: "en",
        allowedRedirectOrigins: [site],
      },
    ],
    centralUrl: new URL(central),
    passkeyRpId: "osthelia.test",
    secret,
    trustedProxies: [],
    socialProviders: { discord: credentials, twitch: credentials, twitter: credentials },
    sendEmail: async () => {},
    pictures,
  }));
});
afterAll(async () => drop?.());
beforeEach(async () => {
  await db.delete(accountActivity);
  await db.delete(rateLimit);
  await db.delete(user);
});
afterEach(() => vi.unstubAllGlobals());

function post(path: string, body: object, cookie = "", origin = site) {
  return app.request(`${origin}/o-id/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { origin, "content-type": "application/json", ...(cookie && { cookie }) },
  });
}

function cookies(response: Response) {
  return response.headers
    .getSetCookie()
    .map((header) => header.split(";", 1)[0])
    .join("; ");
}

async function start(provider: keyof SocialCredentials, { cookie = "", origin = site }: { cookie?: string; origin?: string } = {}) {
  // Tests link more often than the rate limit allows.
  if (cookie) await db.delete(rateLimit);
  const response = await post(
    cookie ? "link-social" : "sign-in/social",
    {
      provider,
      ...(cookie && { password: localPassword }),
      callbackURL: `${origin}/settings`,
      errorCallbackURL: `${origin}/settings?tab=accounts`,
      scopes: provider === "discord" ? ["guilds"] : [],
    },
    cookie,
    origin,
  );
  const body = (await response.json()) as { url: string };
  expect(response.status, JSON.stringify(body)).toBe(200);
  return { url: new URL(body.url), cookie: cookies(response) };
}

async function callback(provider: keyof SocialCredentials, flow: Awaited<ReturnType<typeof start>>) {
  const url = new URL(flow.url.searchParams.get("redirect_uri")!);
  url.searchParams.set("state", flow.url.searchParams.get("state")!);
  url.searchParams.set("code", "test-code");
  if (provider === "discord") url.searchParams.set("iss", "https://discord.com");
  expect(url.pathname).toBe(`/o-id/callback/${provider}`);
  const response = await app.request(url, { headers: { cookie: flow.cookie } });
  expect(response.status, await response.clone().text()).toBe(302);
  await Promise.all(pendingImports.values());
  return response;
}

function mockDiscord(id: string, email: string, username = "handle", verified = true, avatar: string | null = null) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = new URL(input instanceof Request ? input.url : input);
      switch (decodeURIComponent(url.pathname)) {
        case "/api/oauth2/token":
          return Response.json({ access_token: "discord-token", token_type: "Bearer", scope: "identify email" });
        case "/api/users/@me":
          return Response.json({ id, username, global_name: "Équipe One", email, verified, avatar, discriminator: "0" });
        default:
          throw new Error(`Unexpected provider request ${url}`);
      }
    }),
  );
}

async function localSession(email: string, username?: string, emailVerified = false) {
  const id = randomUUID();
  await db.insert(user).values({ id, name: "Local user", email, username, emailVerified });
  await db.insert(account).values({ id: randomUUID(), userId: id, providerId: "credential", accountId: id, password: await hashPassword(localPassword) });
  const ctx = await auth.$context;
  const session = await ctx.internalAdapter.createSession(id, false, { siteId });
  const sig = await makeSignature(session.token, secret);
  return { id, cookie: `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(`${session.token}.${sig}`)}` };
}

async function getSession(cookie: string) {
  const response = await app.request(`${site}/o-id/get-session`, { headers: { cookie } });
  const session = (await response.json()) as Awaited<ReturnType<typeof auth.api.getSession>>;
  if (!session) throw new Error("Expected an authenticated session");
  return session;
}

it("keeps the scopes of the latest sign-in and returns to a callback with a hash", async () => {
  mockDiscord("100001", "scopes@example.test");
  await callback("discord", await start("discord"));
  await db.update(account).set({ providerScope: "identify" });

  const callbackURL = `${central}/login#dashboard-return`;
  const response = await post("sign-in/social", { provider: "discord", callbackURL }, "", central);
  const { url } = (await response.json()) as { url: string };
  const redirected = await callback("discord", { url: new URL(url), cookie: cookies(response) });
  expect(redirected.headers.get("location")).toBe(callbackURL);
  expect(await db.select({ scope: account.providerScope }).from(account)).toEqual([{ scope: "identify,email" }]);
});

it("requests only Discord identify, email and guilds, with callbacks on both hosts", async () => {
  mockDiscord("100000", "two-hosts@example.test");
  for (const origin of [site, central]) {
    const flow = await start("discord", { origin });
    const { url } = flow;
    expect(url.origin).toBe("https://discord.com");
    expect(url.searchParams.get("scope")?.split(" ").sort()).toEqual(["email", "guilds", "identify"]);
    expect(url.searchParams.get("redirect_uri")).toBe(`${origin}/o-id/callback/discord`);
    expect((await callback("discord", flow)).headers.get("location")).toBe(`${origin}/settings`);
  }
});

it.each(["discord", "twitch", "twitter"] as const)("ignores extra %s scopes from the request, on sign-in and when linking", async (provider) => {
  const local = await localSession(`scopes-${provider}@example.test`, undefined, true);
  for (const [path, cookie] of [
    ["sign-in/social", ""],
    ["link-social", local.cookie],
  ] as const) {
    const scopeOf = async (scopes?: string[]) => {
      await db.delete(rateLimit);
      const response = await post(path, { provider, password: localPassword, callbackURL: `${site}/settings`, ...(scopes && { scopes }) }, cookie);
      expect(response.status, path).toBe(200);
      return new URL(((await response.json()) as { url: string }).url).searchParams.get("scope");
    };
    const defaults = await scopeOf();
    expect(defaults, path).toBeTruthy();
    expect(await scopeOf(["guilds", "user:read:email", "channel:manage:broadcast", "tweet.write"]), path).toBe(defaults);
  }
});

it("generates a username that differs from existing ones in more than case", async () => {
  await localSession("case-owner@example.test", "Equipe_One");
  mockDiscord("100009", "case-discord@example.test");
  const signedIn = await callback("discord", await start("discord"));
  expect((await getSession(cookies(signedIn))).user.username).toMatch(/^equipe_one_[a-z0-9]{6}$/);
});

it("generates a unique username and returns current linked accounts with the session", async () => {
  await localSession("username-owner@example.test", "equipe_one");
  mockDiscord("100001", "new-discord@example.test");
  const signedIn = await callback("discord", await start("discord"));
  expect(signedIn.headers.get("location")).toBe(`${site}/settings`);
  const initialSession = await getSession(cookies(signedIn));
  const activity = () => db.select().from(accountActivity).where(eq(accountActivity.userId, initialSession.user.id));
  expect(await activity()).toMatchObject([{ type: "login", actorUserId: initialSession.user.id }]);
  const [created] = await db.select({ emailEverVerified: user.emailEverVerified }).from(user).where(eq(user.id, initialSession.user.id));
  expect(created).toEqual({ emailEverVerified: true });
  expect(initialSession.user).toMatchObject({
    emailVerified: true,
    username: expect.stringMatching(/^equipe_one_[a-z0-9]{6}$/),
    linked_accounts: [{ provider: "discord", id: "100001", username: "handle" }],
  });

  mockDiscord("100001", "new-discord@example.test", "new_handle");
  const nextLogin = await callback("discord", await start("discord"));
  expect((await getSession(cookies(nextLogin))).user).toMatchObject({
    id: initialSession.user.id,
    username: initialSession.user.username,
    linked_accounts: [{ provider: "discord", id: "100001", username: "new_handle" }],
  });
  expect(await activity()).toMatchObject([
    { type: "login", actorUserId: initialSession.user.id },
    { type: "login", actorUserId: initialSession.user.id },
  ]);
});

it("asks for the password before linking an account", async () => {
  const local = await localSession("link-password@example.test", undefined, true);
  const link = (body: object) => post("link-social", { provider: "discord", callbackURL: `${site}/settings`, ...body }, local.cookie);

  expect(await (await link({})).json()).toMatchObject({ code: "REAUTHENTICATION_REQUIRED" });
  expect(await (await link({ password: "wrong-password" })).json()).toMatchObject({ code: "INVALID_PASSWORD" });
  expect((await link({ password: localPassword })).status).toBe(200);
});

it("asks for the second factor after a social sign-in, instead of signing in", async () => {
  const local = await localSession("social-2fa@example.test", undefined, true);
  await db.insert(account).values({ id: randomUUID(), userId: local.id, providerId: "discord", accountId: "100020" });
  await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, local.id));
  await db.delete(session);
  mockDiscord("100020", "social-2fa@example.test");

  for (const [origin, callbackURL, expected] of [
    [site, `${site}/settings`, `${site}/login#two-factor`],
    [central, `${central}/login?client_id=app&sig=abc`, `${central}/login?client_id=app&sig=abc#two-factor`],
    [central, `${central}/login#dashboard-return`, `${central}/login#dashboard-return&two-factor`],
  ] as const) {
    const started = await post("sign-in/social", { provider: "discord", callbackURL }, "", origin);
    const { url } = (await started.json()) as { url: string };
    const response = await callback("discord", { url: new URL(url), cookie: cookies(started) });

    expect(response.headers.get("location")).toBe(expected);
    expect(cookies(response)).toContain("__Host-osthelia.two_factor=");
    expect(await (await app.request(`${origin}/o-id/get-session`, { headers: { cookie: cookies(response) } })).json()).toBeNull();
    expect(await db.$count(session, eq(session.userId, local.id))).toBe(0);
    await db.delete(rateLimit);
  }
});

it("requires explicit linking even if Discord verified the password account's email", async () => {
  const email = "password-user@example.test";
  const local = await localSession(email);
  const [destination] = await db
    .insert(siteTable)
    .values({
      slug: "social-test",
      host: "social.test",
      name: "Social test",
      homeUrl: "https://social.test",
      emailFrom: "id@social.test",
      defaultLocale: "en",
      webhookUrl: "https://social.test/webhook",
      webhookSecret: "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=",
    })
    .returning();
  await db.insert(userSite).values({ userId: local.id, siteId: destination!.id });
  mockDiscord("100002", email);
  const response = await callback("discord", await start("discord"));
  const error = new URL(response.headers.get("location")!);
  expect(error.searchParams.get("tab")).toBe("accounts");
  expect(error.searchParams.get("error")).toBe("account_not_linked");
  expect(cookies(response)).not.toContain("session_token");
  expect(await db.select().from(accountActivity)).toMatchObject([{ type: "login.failed", userId: null, actorUserId: null }]);
  expect((await getSession(local.cookie)).user).toMatchObject({ emailVerified: false, linked_accounts: [] });

  const flow = await start("discord", { cookie: local.cookie });
  expect(flow.url.searchParams.get("scope")?.split(" ").sort()).toEqual(["email", "guilds", "identify"]);
  const linked = await callback("discord", flow);
  expect(linked.headers.get("location")).toBe(`${site}/settings`);
  expect((await getSession(local.cookie)).user).toMatchObject({
    emailVerified: true,
    linked_accounts: [{ provider: "discord", id: "100002", username: "handle" }],
  });

  expect((await db.select({ emailEverVerified: user.emailEverVerified }).from(user).where(eq(user.id, local.id)))[0]).toEqual({
    emailEverVerified: true,
  });

  const listed = await app.request(`${site}/o-id/list-accounts`, { headers: { cookie: local.cookie } });
  const accounts = (await listed.json()) as { id: string; providerId: string }[];
  const discord = accounts.find(({ providerId }) => providerId === "discord");
  expect(discord).toBeDefined();
  expect(discord).not.toHaveProperty("accessToken");
  expect(discord).not.toHaveProperty("refreshToken");
  for (const path of ["get-access-token", "refresh-token"]) {
    expect((await post(path, { accountId: discord!.id }, local.cookie)).status).toBe(404);
  }
  const unlinked = await post("unlink-account", { accountId: discord!.id }, local.cookie);
  expect(unlinked.status).toBe(200);
  expect((await getSession(local.cookie)).user.linked_accounts).toEqual([]);
  expect((await db.select().from(accountActivity).where(eq(accountActivity.userId, local.id))).map(({ type }) => type).sort()).toEqual([
    "account.linked",
    "account.unlinked",
  ]);

  const deliveries = await db.select().from(webhookDelivery).where(eq(webhookDelivery.siteId, destination!.id));
  const linkedAccount = { provider: "discord", id: "100002", username: "handle" };
  expect(deliveries.filter(({ event }) => event === "account.linked")).toMatchObject([
    { payload: { type: "account.linked", data: { user: { id: local.id, linked_accounts: [linkedAccount] }, account: linkedAccount } } },
  ]);
  expect(deliveries.filter(({ event }) => event === "account.unlinked")).toMatchObject([
    { payload: { type: "account.unlinked", data: { user: { id: local.id, linked_accounts: [] }, account: linkedAccount } } },
  ]);
  expect(JSON.stringify(deliveries)).not.toContain("discord-token");
});

it("refuses a new account whose email the provider didn't verify, but signs in a linked one", async () => {
  mockDiscord("100010", "unverified-discord@example.test", "handle", false);
  const refused = await callback("discord", await start("discord"));
  const error = new URL(refused.headers.get("location")!);
  expect(error.pathname).toBe("/settings");
  expect(error.searchParams.get("error")).toBe("EMAIL_NOT_VERIFIED");
  expect(cookies(refused)).not.toContain("session_token");
  expect(await db.select().from(user).where(eq(user.email, "unverified-discord@example.test"))).toEqual([]);

  const claims = Buffer.from(JSON.stringify({ sub: "200002", email: "twitch-200002@example.test", email_verified: false })).toString("base64url");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ access_token: "twitch-token", id_token: `e30.${claims}.mock-signature` })),
  );
  const twitch = await callback("twitch", await start("twitch"));
  expect(new URL(twitch.headers.get("location")!).searchParams.get("error")).toBe("EMAIL_NOT_VERIFIED");
  expect(await db.select().from(user).where(eq(user.email, "twitch-200002@example.test"))).toEqual([]);

  // An account that already has the link signs in with it, as imported accounts do.
  const local = await localSession("imported-link@example.test");
  await db.insert(account).values({ id: randomUUID(), userId: local.id, providerId: "discord", accountId: "100011" });
  mockDiscord("100011", "other-address@example.test", "handle", false);
  const signedIn = await callback("discord", await start("discord"));
  expect((await getSession(cookies(signedIn))).user).toMatchObject({ id: local.id, emailVerified: false });
});

it("links a provider to an unconfirmed account only if the provider verified the account's own email", async () => {
  const local = await localSession("unconfirmed-link@example.test");
  for (const [email, verified] of [
    ["someone-else@example.test", true],
    ["unconfirmed-link@example.test", false],
  ] as const) {
    mockDiscord("100012", email, "handle", verified);
    const refused = await callback("discord", await start("discord", { cookie: local.cookie }));
    const error = new URL(refused.headers.get("location")!);
    expect(error.searchParams.get("tab"), email).toBe("accounts");
    expect(error.searchParams.get("error"), email).toBe("EMAIL_NOT_VERIFIED");
    expect((await getSession(local.cookie)).user, email).toMatchObject({ emailVerified: false, linked_accounts: [] });
  }

  mockDiscord("100012", "Unconfirmed-Link@example.test");
  const linked = await callback("discord", await start("discord", { cookie: local.cookie }));
  expect(linked.headers.get("location")).toBe(`${site}/settings`);
  expect((await getSession(local.cookie)).user).toMatchObject({ emailVerified: true, linked_accounts: [{ provider: "discord", id: "100012" }] });

  // Once confirmed, any provider account links.
  mockDiscord("100013", "someone-else@example.test", "handle", false);
  expect((await callback("discord", await start("discord", { cookie: local.cookie }))).headers.get("location")).toBe(`${site}/settings`);
});

it("returns the linking conflict code and preserves the original owner", async () => {
  const owner = await localSession("link-owner@example.test", undefined, true);
  const other = await localSession("link-other@example.test");
  mockDiscord("100003", "different-email@example.test");
  const linked = await callback("discord", await start("discord", { cookie: owner.cookie }));
  expect(linked.headers.get("location")).toBe(`${site}/settings`);
  mockDiscord("100003", "link-other@example.test");
  const conflict = await callback("discord", await start("discord", { cookie: other.cookie }));
  expect(new URL(conflict.headers.get("location")!).searchParams.get("error")).toBe("account_already_linked_to_different_user");
  expect((await getSession(other.cookie)).user).toMatchObject({ emailVerified: false, linked_accounts: [] });
  expect((await getSession(owner.cookie)).user).toMatchObject({
    emailVerified: true,
    linked_accounts: [{ provider: "discord", id: "100003", username: "handle" }],
  });
});

it("uses the Twitch email_verified claim and preferred username", async () => {
  const sub = "200001";
  const claims = Buffer.from(JSON.stringify({ sub, email: `twitch-${sub}@example.test`, email_verified: true, preferred_username: `twitch_${sub}` })).toString(
    "base64url",
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ access_token: "twitch-token", id_token: `e30.${claims}.mock-signature` })),
  );
  const flow = await start("twitch");
  expect(flow.url.searchParams.get("claims")).toContain("email_verified");
  const signedIn = await callback("twitch", flow);
  expect((await getSession(cookies(signedIn))).user).toMatchObject({
    emailVerified: true,
    linked_accounts: [{ provider: "twitch", id: sub, username: `twitch_${sub}` }],
  });
});

it("uses X's handle and only verifies an email confirmed by X", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname === "/2/oauth2/token") return Response.json({ access_token: "x-token" });
      if (url.pathname === "/2/users/me" && url.searchParams.get("user.fields") === "profile_image_url") {
        return Response.json({ data: { id: "300001", username: "x_handle", name: "X Display Name" } });
      }
      if (url.pathname === "/2/users/me" && url.searchParams.get("user.fields") === "confirmed_email") {
        return Response.json({ data: { id: "300001", confirmed_email: "x-confirmed@example.test" } });
      }
      throw new Error(`Unexpected provider request ${url}`);
    }),
  );
  const flow = await start("twitter");
  expect(flow.url.searchParams.get("code_challenge_method")).toBe("S256");
  const signedIn = await callback("twitter", flow);
  expect((await getSession(cookies(signedIn))).user).toMatchObject({
    email: "x-confirmed@example.test",
    emailVerified: true,
    linked_accounts: [{ provider: "twitter", id: "300001", username: "x_handle" }],
  });
});

it("selects and refreshes a linked account picture without replacing the user's name", async () => {
  const local = await localSession("pictures@example.test", "local");
  const profile = async () => (await getSession(local.cookie)).user;

  mockDiscord("400000", "pictures@example.test", "linked", true, "original");
  await callback("discord", await start("discord", { cookie: local.cookie }));
  const select = await post("profile", { picture_account: { provider: "discord", id: "400000" } }, local.cookie);
  expect(select.status, await select.clone().text()).toBe(200);
  expect(await select.json()).toMatchObject({ picture: "https://cdn.osthelia.test/avatars/400000/original.png", name: "Local user" });
  const choices = await app.request(`${site}/o-id/account/pictures`, { headers: { cookie: local.cookie } });
  expect(await choices.json()).toEqual([
    { provider: "discord", id: "400000", username: "linked", picture: "https://cdn.discordapp.com/avatars/400000/original.png", current: true },
  ]);

  const other = await localSession("other-picture@example.test");
  const denied = await post("profile", { picture_account: { provider: "discord", id: "400000" } }, other.cookie);
  expect(denied.status).toBe(404);

  mockDiscord("400000", "pictures@example.test", "linked", true, "updated");
  await callback("discord", await start("discord"));
  expect(await profile()).toMatchObject({ picture: "https://cdn.osthelia.test/avatars/400000/updated.png", name: "Local user" });

  expect((await post("profile", { picture_account: null }, local.cookie)).status).toBe(200);
  await callback("discord", await start("discord"));
  expect(await profile()).toMatchObject({ picture: null, name: "Local user" });
});

it("uses a new social account's picture and refreshes it on the next sign-in", async () => {
  mockDiscord("400001", "social-picture@example.test", "linked", true, "original");
  const first = await callback("discord", await start("discord"));
  expect((await getSession(cookies(first))).user).toMatchObject({ picture: "https://cdn.osthelia.test/avatars/400001/original.png" });

  mockDiscord("400001", "social-picture@example.test", "linked", true, "updated");
  const next = await callback("discord", await start("discord"));
  expect((await getSession(cookies(next))).user).toMatchObject({ picture: "https://cdn.osthelia.test/avatars/400001/updated.png" });
});

it("keeps an imported picture until the corresponding provider signs in, and clears it if the account is unlinked", async () => {
  const local = await localSession("imported@example.test", "imported");
  const linkId = randomUUID();
  await db.update(user).set({ image: "https://cdn.discordapp.com/avatars/400002/old.png" }).where(eq(user.id, local.id));
  await db.insert(account).values({ id: linkId, userId: local.id, providerId: "discord", accountId: "400002" });

  mockDiscord("400002", "imported@example.test", "linked", true, "new");
  await callback("discord", await start("discord"));
  expect((await getSession(local.cookie)).user).toMatchObject({ picture: "https://cdn.osthelia.test/avatars/400002/new.png", name: "Local user" });

  expect((await post("unlink-account", { accountId: linkId }, local.cookie)).status).toBe(200);
  expect((await getSession(local.cookie)).user).toMatchObject({ picture: null, linked_accounts: [] });
});

it("signs in without a provider picture that moderation refuses, and keeps the previous one", async () => {
  refused.add("https://cdn.discordapp.com/avatars/400003/bad.png");
  mockDiscord("400003", "refused-picture@example.test", "linked", true, "bad");
  const first = await callback("discord", await start("discord"));
  expect((await getSession(cookies(first))).user).toMatchObject({ picture: null });

  mockDiscord("400003", "refused-picture@example.test", "linked", true, "good");
  await callback("discord", await start("discord"));
  mockDiscord("400003", "refused-picture@example.test", "linked", true, "bad");
  const next = await callback("discord", await start("discord"));
  expect((await getSession(cookies(next))).user).toMatchObject({ picture: "https://cdn.osthelia.test/avatars/400003/good.png" });
  expect(removed).not.toContain("https://cdn.osthelia.test/avatars/400003/good.png");
});

it("does not check a refused provider picture again on the next sign-in", async () => {
  const source = "https://cdn.discordapp.com/avatars/400004/bad.png";
  refused.add(source);
  mockDiscord("400004", "refused-again@example.test", "linked", true, "bad");
  await callback("discord", await start("discord"));
  await callback("discord", await start("discord"));
  expect(imports.filter((imported) => imported === source)).toHaveLength(1);
});

it("removes the imported file when the profile can't be saved", async () => {
  await localSession("taken-name@example.test", "taken");
  const local = await localSession("orphan@example.test", "orphan");
  await db.insert(account).values({
    id: randomUUID(),
    userId: local.id,
    providerId: "discord",
    accountId: "400005",
    providerImage: "https://cdn.discordapp.com/avatars/400005/orphan.png",
  });
  const response = await post("profile", { picture_account: { provider: "discord", id: "400005" }, username: "taken" }, local.cookie);
  expect(await response.json()).toMatchObject({ code: "USERNAME_IS_ALREADY_TAKEN" });
  expect(removed).toContain("https://cdn.osthelia.test/avatars/400005/orphan.png");
});

it("limits how often a linked account's picture is imported", async () => {
  const local = await localSession("import-limit@example.test");
  await db.insert(account).values({
    id: randomUUID(),
    userId: local.id,
    providerId: "discord",
    accountId: "400006",
    providerImage: "https://cdn.discordapp.com/avatars/400006/again.png",
  });
  const statuses: number[] = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    statuses.push((await post("profile", { picture_account: { provider: "discord", id: "400006" } }, local.cookie)).status);
    expect((await post("profile", { picture_account: null }, local.cookie)).status).toBe(200);
  }
  expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
});

it("deletes the picture file of an account removed from a never verified user", async () => {
  const local = await localSession("never-verified@example.test");
  const linkId = randomUUID();
  const image = "https://cdn.osthelia.test/avatars/400007/registrant.png";
  await db.insert(account).values({ id: linkId, userId: local.id, providerId: "discord", accountId: "400007" });
  await db.update(user).set({ image, imageAccountId: linkId }).where(eq(user.id, local.id));
  const context = { baseURL: central, options: { baseURL: central } };

  expect(await clearNeverVerifiedAccount(db, { context }, local.id, { keepPassword: true, pictures })).toBe(true);
  expect(removed).toContain(image);
  expect((await db.select({ image: user.image }).from(user).where(eq(user.id, local.id)))[0]).toEqual({ image: null });
});
