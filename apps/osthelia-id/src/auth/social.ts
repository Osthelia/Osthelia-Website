import { createHash, randomInt, randomUUID } from "node:crypto";
import { ErrorCode, type LinkedAccount, type SocialProvider } from "@osthelia/id-contract";
import type { BetterAuthOptions } from "better-auth";
import { createAuthMiddleware, isAPIError } from "better-auth/api";
import { and, eq, gt } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { account, user, verification } from "../db/schema/index.ts";
import { withoutQueryValues } from "../log.ts";
import { type PictureService, providerOfPicture } from "../profile/pictures.ts";
import { queueProfileUpdate, readProfiles, socialProviderIds } from "../profile/profiles.ts";
import { queueUserEvent } from "../webhooks/queue.ts";
import { type ActivityContext, recordActivity } from "./activity.ts";
import type { SchemaOptions } from "./options.ts";
import { usernameOwner } from "./username.ts";

export { socialProviderIds };
export type SocialCredentials = Partial<Record<SocialProvider, { clientId: string; clientSecret: string }>>;

/** A free username made from a name or email, as social sign-up gives one. */
export async function generateUsername(base: string, isTaken: (username: string) => Promise<boolean>) {
  const slug = base
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
  const prefix = slug.length >= 3 ? slug : "user";

  let candidate = prefix;
  while (await isTaken(candidate)) {
    const suffix = randomInt(36 ** 6)
      .toString(36)
      .padStart(6, "0");
    candidate = `${prefix}_${suffix}`;
  }
  return candidate;
}

// Carry the handle from the provider's raw profile to its account row.
const providerFields = {
  disableIdTokenSignIn: true,
  getAccountFields: (tokens: { scopes?: string[] }, profile: { emailVerified: boolean; providerUsername?: unknown; image?: string }) => ({
    providerScope: tokens.scopes?.join(","),
    providerImage: httpsPicture(profile.image),
    providerUsername: typeof profile.providerUsername === "string" ? profile.providerUsername.trim().slice(0, 100) || undefined : undefined,
  }),
};

function httpsPicture(image?: string | null): string | null {
  if (!image || image.length > 2048) return null;
  const url = URL.parse(image);
  return url?.protocol === "https:" && !url.username && !url.password ? url.href : null;
}

/** Imports running after their sign-in was answered. */
export const pendingImports = new Map<string, Promise<void>>();

// A picture that was turned down is not checked again for this long.
const rejectionMs = 30 * 24 * 60 * 60 * 1000;

/**
 * Makes a moderated copy of a linked account's picture the user's, while that account is still their picture source. A
 * sign-in never waits for it or fails because of it: after a passing failure the next one tries again.
 */
async function importProviderPicture(db: Db, pictures: PictureService, userId: string, accountRowId: string, source: string) {
  const [current] = await db.select({ image: user.image }).from(user).where(eq(user.id, userId));
  if (!current || current.image === pictures.importedUrl(userId, source)) return;
  const identifier = `picture-rejected-${createHash("sha256").update(`${userId}\n${source}`).digest("hex")}`;
  const [known] = await db
    .select({ code: verification.value })
    .from(verification)
    .where(and(eq(verification.identifier, identifier), gt(verification.expiresAt, new Date())));
  let rejection = known?.code;
  let url: string | null = null;
  if (!rejection) {
    try {
      url = await pictures.importFrom(userId, source);
    } catch (error) {
      const code = isAPIError(error) ? error.body?.code : undefined;
      if (code !== ErrorCode.PICTURE_REFUSED && code !== ErrorCode.INVALID_PICTURE) throw error;
      rejection = code;
      await db.insert(verification).values({ id: randomUUID(), identifier, value: code, expiresAt: new Date(Date.now() + rejectionMs) });
    }
  }
  // A refused picture must not stay shown through an address still pointing at the provider.
  if (rejection && (rejection !== ErrorCode.PICTURE_REFUSED || !current.image || !providerOfPicture(current.image))) return;
  const replaced = await db.transaction(async (tx) => {
    const [latest] = await tx.select({ image: user.image, selected: user.imageAccountId }).from(user).where(eq(user.id, userId)).for("update");
    const [linked] = await tx.select({ source: account.providerImage }).from(account).where(eq(account.id, accountRowId));
    // The user or the provider may have changed the picture in the meantime.
    if (latest?.selected !== accountRowId || linked?.source !== source) return url;
    await tx.update(user).set({ image: url }).where(eq(user.id, userId));
    await queueProfileUpdate(tx, userId);
    return latest.image;
  });
  if (replaced !== url || !url) await pictures.remove(replaced);
  else {
    const [latest] = await db.select({ image: user.image }).from(user).where(eq(user.id, userId));
    if (latest?.image !== url) await pictures.remove(url);
  }
}

type SocialAccount = Pick<typeof account.$inferSelect, "id" | "userId" | "providerId" | "accountId"> & { providerUsername?: unknown };

/** Tells the sites about a linked or unlinked provider account. */
export async function queueAccountChange(
  tx: Pick<Db, "query" | "select" | "insert">,
  linked: SocialAccount,
  provider: SocialProvider,
  type: "account.linked" | "account.unlinked",
) {
  const [profile] = await readProfiles(tx, [linked.userId]);
  if (!profile) return;
  const changedAccount: LinkedAccount = {
    provider,
    id: linked.accountId,
    username: typeof linked.providerUsername === "string" ? linked.providerUsername : null,
  };
  await queueUserEvent(tx, { type, data: { user: profile, account: changedAccount } });
  await queueUserEvent(tx, { type: "user.updated", data: { user: profile } });
}

export function socialAuth(db: Db, options: SchemaOptions, { discord, twitch, twitter }: SocialCredentials = {}, pictures?: PictureService) {
  const socialRegistrations = new WeakSet<Request>();
  const verifiedLinks = new WeakMap<Request, { userId: string; email: string }>();

  async function verifyLinkedEmail(linked: { userId: string }, ctx: { request?: Request } | null) {
    const verified = ctx?.request && verifiedLinks.get(ctx.request);
    // Other account updates (a password reset, for one) have no verified link, and may not carry the user ID.
    if (!verified || verified.userId !== linked.userId) return;
    await db
      .update(user)
      .set({ emailVerified: true, emailEverVerified: true })
      .where(and(eq(user.id, linked.userId), eq(user.email, verified.email), eq(user.emailVerified, false)));
  }

  function startImport(pictures: PictureService, userId: string, accountRowId: string, source: string) {
    const key = `${userId}\n${source}`;
    if (pendingImports.has(key)) return;
    const running = importProviderPicture(db, pictures, userId, accountRowId, source)
      .catch((error) => console.error("[pictures] provider picture not imported", withoutQueryValues(error)))
      .finally(() => pendingImports.delete(key));
    pendingImports.set(key, running);
  }

  async function saveLinkedProfile(linked: SocialAccount, ctx: (ActivityContext & { path: string }) | null, created: boolean) {
    const provider = socialProviderIds.find((provider) => provider === linked.providerId);
    if (ctx?.path !== "/callback/:id" || !provider) return;
    await verifyLinkedEmail(linked, ctx);
    let source: string | null = null;
    let dropped: string | null = null;
    await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: user.id, image: user.image, selected: user.imageAccountId })
        .from(user)
        .where(eq(user.id, linked.userId))
        .for("update");
      if (!current) return;
      const [saved] = await tx.select({ image: account.providerImage }).from(account).where(eq(account.id, linked.id));
      if (!saved) return;

      let selected = current.selected;
      if (selected === null && ctx.request && socialRegistrations.has(ctx.request)) selected = linked.id;
      // Older accounts may have a picture URL without its source. Adopt it on sign-in
      // only when its provider has one linked account. A removed picture stays empty.
      if (selected === null && current.image && providerOfPicture(current.image) === provider) {
        const matches = await tx
          .select({ id: account.id })
          .from(account)
          .where(and(eq(account.userId, current.id), eq(account.providerId, provider)))
          .limit(2);
        if (matches.length === 1 && matches[0]?.id === linked.id) selected = linked.id;
      }
      if (selected === linked.id) {
        // The picture itself is only replaced once its copy has passed moderation.
        source = saved.image;
        if (!source) dropped = current.image;
        const image = source ? current.image : null;
        if (current.selected !== selected || current.image !== image) {
          await tx.update(user).set({ imageAccountId: selected, image }).where(eq(user.id, current.id));
        }
      }
      if (created && !(ctx.request && socialRegistrations.has(ctx.request))) {
        await recordActivity(tx, ctx, "account.linked", linked.userId, linked.userId);
        await queueAccountChange(tx, linked, provider, "account.linked");
      } else {
        await queueProfileUpdate(tx, current.id);
      }
    });
    await pictures?.remove(dropped);
    if (source && pictures) startImport(pictures, linked.userId, linked.id, source);
  }

  return {
    socialProviders: {
      discord: discord && {
        ...discord,
        ...providerFields,
        // For the server membership check behind Discord direct messages (discord/internal.ts).
        scope: ["guilds"],
        mapProfileToUser: ({ username, verified }) => ({ providerUsername: username, emailVerified: verified === true }),
      },
      twitch: twitch && {
        ...twitch,
        ...providerFields,
        mapProfileToUser: ({ preferred_username, email_verified }) => ({
          providerUsername: preferred_username,
          emailVerified: email_verified === true,
        }),
      },
      twitter: twitter && {
        ...twitter,
        ...providerFields,
        mapProfileToUser: ({ data }) => ({ providerUsername: data.username }),
      },
    },
    // Provider tokens are only used by the identity server.
    disabledPaths: ["/get-access-token", "/refresh-token"],
    account: {
      ...options.account,
      encryptOAuthTokens: true,
      accountLinking: {
        enabled: true,
        disableImplicitLinking: true,
        // Explicit linking requires a live local session and proof of control of the provider account.
        trustedProviders: [...socialProviderIds],
        allowDifferentEmails: true,
      },
    },
    user: {
      ...options.user,
      validateUserInfo: async ({ user: profile, source }, ctx) => {
        if (source.method !== "oauth" || !socialProviderIds.some((provider) => provider === source.oauth?.providerId)) return;
        const providerEmail = profile.emailVerified === true && profile.email ? profile.email.toLowerCase() : null;
        // A new account gets the provider's email, so the provider must have verified it.
        if (source.action === "create-user" && !providerEmail) {
          return { error: ErrorCode.EMAIL_NOT_VERIFIED, errorDescription: "Verify your email address with the provider first" };
        }
        if (source.action !== "link-account" || !profile.id) return;
        // Until its email is confirmed, an account only links a provider that verified that same email.
        const [owner] = await db.select({ email: user.email, emailVerified: user.emailVerified }).from(user).where(eq(user.id, profile.id));
        if (owner && !owner.emailVerified && providerEmail !== owner.email) {
          return { error: ErrorCode.EMAIL_NOT_VERIFIED, errorDescription: "Confirm your email address first" };
        }
        if (providerEmail && ctx.request) verifiedLinks.set(ctx.request, { userId: profile.id, email: providerEmail });
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if ((ctx.path === "/sign-in/social" || ctx.path === "/link-social") && ctx.body?.scopes) {
          // Better Auth appends scopes from the request to the provider defaults. Every provider gets only its defaults.
          return { context: { body: { ...ctx.body, scopes: [] } } };
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (profile, ctx) => {
            if (ctx?.path !== "/callback/:id" || !socialProviderIds.some((provider) => provider === ctx.params?.id)) return;
            const username = await generateUsername(profile.name || profile.email, async (candidate) => (await usernameOwner(db, candidate)) !== undefined);
            if (ctx.request) socialRegistrations.add(ctx.request);
            // After the username plugin's hook, so both forms are set here. Generated usernames are lowercase.
            // The provider's picture is imported once the account is linked, after moderation.
            return { data: { username, displayUsername: username, image: null } };
          },
        },
        update: {
          after: async (updated, ctx) => {
            if (ctx && ["/update-user", "/verify-email", "/change-email"].includes(ctx.path)) await queueProfileUpdate(db, updated.id);
          },
        },
      },
      account: {
        create: { after: (linked, ctx) => saveLinkedProfile(linked, ctx, true) },
        update: { after: (linked, ctx) => saveLinkedProfile(linked, ctx, false) },
        delete: {
          after: async (removed, ctx) => {
            const provider = socialProviderIds.find((provider) => provider === removed.providerId);
            if (ctx?.path !== "/unlink-account" || !provider) return;
            let dropped: string | null = null;
            await db.transaction(async (tx) => {
              const [current] = await tx.select({ image: user.image, selected: user.imageAccountId }).from(user).where(eq(user.id, removed.userId));
              if (current?.selected === removed.id) dropped = current.image;
              await tx
                .update(user)
                .set({ image: null, imageAccountId: null })
                .where(and(eq(user.id, removed.userId), eq(user.imageAccountId, removed.id)));
              await recordActivity(tx, ctx, "account.unlinked", removed.userId, removed.userId);
              await queueAccountChange(tx, removed, provider, "account.unlinked");
            });
            await pictures?.remove(dropped);
          },
        },
      },
    },
  } satisfies BetterAuthOptions;
}
