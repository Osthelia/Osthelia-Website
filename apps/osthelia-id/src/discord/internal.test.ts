import { createHash, randomUUID } from "node:crypto";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.ts";
import { account, site, user, userSite } from "../db/schema/index.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { loadSites } from "../auth/auth.ts";

const secret = "test-only-secret-0123456789abcdef0123456789";
const guild = "123456789012345678";
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let internal: ReturnType<typeof createApp>["internal"];

beforeAll(async () => {
  database = await createTestDatabase();
  const { db } = database;
  const siteRow = (slug: string, serviceScopes: string[]) => ({
    host: `${slug}.test`,
    slug,
    name: slug,
    homeUrl: `https://${slug}.test`,
    emailFrom: `no-reply@${slug}.test`,
    defaultLocale: "en",
    serviceScopes,
    serviceKeyHash: createHash("sha256").update(`${slug}-key`).digest("hex"),
  });
  await db.insert(site).values([siteRow("allowed", ["discord:read"]), siteRow("other", ["profiles:read"])]);
  ({ internal } = createApp({
    db,
    sites: await loadSites(db),
    centralUrl: new URL("https://auth.osthelia.test"),
    passkeyRpId: "osthelia.test",
    secret,
    trustedProxies: [],
    socialProviders: { discord: { clientId: "test-client", clientSecret: "test-secret" } },
    sendEmail: async () => {},
  }));
});
afterAll(async () => database.drop());
afterEach(() => vi.unstubAllGlobals());

async function createUser(discord?: { scope?: string; expired?: boolean }, { usedSite = true } = {}) {
  const { db } = database;
  const id = randomUUID();
  await db.insert(user).values({ id, name: "Test", email: `${id}@example.test` });
  if (usedSite) {
    const [allowed] = await db.select({ id: site.id }).from(site).where(eq(site.slug, "allowed"));
    await db.insert(userSite).values({ userId: id, siteId: allowed!.id });
  }
  if (discord) {
    await db.insert(account).values({
      id: randomUUID(),
      userId: id,
      providerId: "discord",
      accountId: id,
      accessToken: await symmetricEncrypt({ key: secret, data: "old-access" }),
      refreshToken: await symmetricEncrypt({ key: secret, data: "old-refresh" }),
      accessTokenExpiresAt: new Date(Date.now() + (discord.expired ? -60_000 : 3_600_000)),
      scope: discord.scope ?? "identify,email,guilds",
      updatedAt: new Date(),
    });
  }
  return id;
}

function mockDiscord(guilds: string[], status = 200) {
  const calls: { url: string; authorization: string | null }[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    calls.push({ url: request.url, authorization: request.headers.get("authorization") });
    if (request.url.endsWith("/oauth2/token")) {
      return Response.json({ access_token: "new-access", refresh_token: "new-refresh", token_type: "Bearer", expires_in: 3600 });
    }
    return Response.json(
      guilds.map((id) => ({ id })),
      { status },
    );
  });
  return calls;
}

const ask = (id: string, guildId = guild, key = "allowed-key") =>
  internal.request(`/internal/users/${id}/discord?guild_id=${guildId}`, { headers: { authorization: `Bearer ${key}` } });

describe("Discord membership", () => {
  it("says nothing about a user who never used the site", async () => {
    const id = await createUser({}, { usedSite: false });
    const calls = mockDiscord([guild]);
    expect((await ask(id)).status).toBe(404);
    expect((await internal.request(`/internal/users/${id}/discord/guilds`, { headers: { authorization: "Bearer allowed-key" } })).status).toBe(404);
    expect(calls).toEqual([]);
  });

  it("says whether the linked account is in the server", async () => {
    const id = await createUser({});
    const calls = mockDiscord([guild]);
    expect(await (await ask(id)).json()).toEqual({ discord_id: id, guild_member: true });
    expect(calls).toEqual([{ url: "https://discord.com/api/users/@me/guilds", authorization: "Bearer old-access" }]);
    expect(await (await ask(id, "999999999999999999")).json()).toEqual({ discord_id: id, guild_member: false });
  });

  it("lists the servers with their permissions", async () => {
    const id = await createUser({});
    mockDiscord([guild]);
    const answer = await internal.request(`/internal/users/${id}/discord/guilds`, { headers: { authorization: "Bearer allowed-key" } });
    expect(await answer.json()).toEqual({ discord_id: id, guilds: [{ id: guild }] });
  });

  it("refreshes an expired token once for parallel requests, and keeps the new one", async () => {
    const id = await createUser({ expired: true });
    const calls = mockDiscord([guild]);
    const answers = await Promise.all([ask(id), ask(id)]);
    for (const answer of answers) expect(await answer.json()).toEqual({ discord_id: id, guild_member: true });
    expect(calls.filter(({ url }) => url.endsWith("/oauth2/token"))).toHaveLength(1);

    const [stored] = await database.db.select().from(account).where(eq(account.userId, id));
    expect(await symmetricDecrypt({ key: secret, data: stored!.refreshToken! })).toBe("new-refresh");
  });

  it("doesn't know without the guilds scope or when Discord refuses", async () => {
    const unscoped = await createUser({ scope: "identify,email" });
    const calls = mockDiscord([guild], 401);
    expect(await (await ask(unscoped)).json()).toEqual({ discord_id: unscoped, guild_member: null });
    expect(calls).toEqual([]);

    const refused = await createUser({});
    expect(await (await ask(refused)).json()).toEqual({ discord_id: refused, guild_member: null });
  });

  it("answers without an account, and refuses bad input and other sites", async () => {
    const id = await createUser();
    expect(await (await ask(id)).json()).toEqual({ discord_id: null, guild_member: null });
    expect((await ask(randomUUID())).status).toBe(404);
    expect((await ask(id, "abc")).status).toBe(400);
    expect((await ask(id, guild, "other-key")).status).toBe(403);
    expect((await ask(id, guild, "unknown-key")).status).toBe(401);
  });
});
