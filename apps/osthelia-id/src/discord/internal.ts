import { type ApiError, type DiscordGuild, type DiscordGuilds, type DiscordMembership, ErrorCode } from "@osthelia/id-contract";
import { and, asc, eq } from "drizzle-orm";
import type { Context } from "hono";
import * as z from "zod";
import type { Auth } from "../auth/auth.ts";
import type { Db } from "../db/index.ts";
import { account, site, user, userSite } from "../db/schema/index.ts";

// Set by the internal API once it has read the service key.
type Env = { Variables: { keyHash: string } };

const userId = z.guid().transform((id) => id.toLowerCase());
const guildId = z.string().regex(/^\d{17,20}$/);
const discordTimeoutMs = 4000;
/** Discord limits this route tightly, and server lists change rarely. */
const guildsTtlMs = 60_000;
const maxCached = 500;

/** The servers of a user's linked Discord account. The token stays here, only the answers go out. */
export function discordRoutes(db: Db, auth: Auth) {
  // Discord refresh tokens are single use: concurrent requests for one account share the lookup, refresh included.
  const pending = new Map<string, Promise<DiscordGuild[] | null>>();
  const cache = new Map<string, { at: number; guilds: DiscordGuild[] }>();

  async function fetchGuilds(accountId: string, owner: string) {
    try {
      const { accessToken } = await auth.api.getAccessToken({ body: { accountId, userId: owner } });
      if (!accessToken) return null;
      const response = await fetch("https://discord.com/api/users/@me/guilds", {
        headers: { authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(discordTimeoutMs),
      });
      if (!response.ok) return null;
      const guilds = ((await response.json()) as DiscordGuild[]).map(({ id, name, icon, owner, permissions }) => ({ id, name, icon, owner, permissions }));
      cache.delete(accountId);
      cache.set(accountId, { at: Date.now(), guilds });
      // Oldest first: a Map keeps insertion order.
      if (cache.size > maxCached) cache.delete(cache.keys().next().value!);
      return guilds;
    } catch {
      return null;
    }
  }

  /** Null when Discord can't tell: no usable token, a refused one, or no answer. */
  function readGuilds(accountId: string, owner: string): Promise<DiscordGuild[] | null> {
    const cached = cache.get(accountId);
    if (cached && Date.now() - cached.at < guildsTtlMs) return Promise.resolve(cached.guilds);
    let request = pending.get(accountId);
    if (!request) {
      request = fetchGuilds(accountId, owner).finally(() => pending.delete(accountId));
      pending.set(accountId, request);
    }
    return request;
  }

  /** The user's Discord account and its servers, or undefined for a user who is unknown or never used the site. */
  async function lookup(rawId: string | undefined, keyHash: string) {
    const id = userId.safeParse(rawId);
    const [found] = id.success
      ? await db
          .select({ id: user.id })
          .from(user)
          .innerJoin(userSite, eq(userSite.userId, user.id))
          .innerJoin(site, and(eq(site.id, userSite.siteId), eq(site.serviceKeyHash, keyHash)))
          .where(eq(user.id, id.data))
      : [];
    if (!found) return undefined;
    const [linked] = await db
      .select({ id: account.id, discordId: account.accountId, scope: account.scope, signInScope: account.providerScope })
      .from(account)
      .where(and(eq(account.userId, found.id), eq(account.providerId, "discord")))
      .orderBy(asc(account.createdAt))
      .limit(1);
    if (!linked) return { discordId: null, guilds: null };
    const granted = (linked.signInScope ?? linked.scope)?.split(/[ ,]+/).includes("guilds");
    return { discordId: linked.discordId, guilds: granted ? await readGuilds(linked.id, found.id) : null };
  }

  const userNotFound = { code: ErrorCode.USER_NOT_FOUND, message: "User not found" } satisfies ApiError;

  return {
    async membership(c: Context<Env>) {
      const guild = guildId.safeParse(c.req.query("guild_id"));
      if (!guild.success) {
        return c.json({ code: ErrorCode.VALIDATION_ERROR, message: "guild_id must be a Discord server ID" } satisfies ApiError, 400);
      }
      const found = await lookup(c.req.param("id"), c.get("keyHash"));
      if (!found) return c.json(userNotFound, 404);
      const member = found.guilds?.some(({ id }) => id === guild.data) ?? null;
      return c.json({ discord_id: found.discordId, guild_member: member } satisfies DiscordMembership);
    },

    async guilds(c: Context<Env>) {
      const found = await lookup(c.req.param("id"), c.get("keyHash"));
      if (!found) return c.json(userNotFound, 404);
      return c.json({ discord_id: found.discordId, guilds: found.guilds } satisfies DiscordGuilds);
    },
  };
}
