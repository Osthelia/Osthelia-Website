import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { ErrorCode } from "@osthelia/id-contract";
import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getAuthoritativeSessionFromCtx, isAPIError } from "better-auth/api";
import { parseCookies } from "better-auth/cookies";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import type { PictureService } from "../profile/pictures.ts";
import { account, oauthAccessToken, oauthRefreshToken, passkey, session, twoFactor, user } from "../db/schema/index.ts";
import { queueUserEvent } from "../webhooks/queue.ts";
import { type ActivityContext, recordActivity } from "./activity.ts";
import { queueAccountChange, socialProviderIds } from "./social.ts";

// Anyone can register someone else's address and sign in. Until the address is confirmed, the account gets
// nothing that would let that person back in after its owner takes it over. Linking is checked in the social callback.
const protectedPaths = new Set(["/passkey/generate-register-options", "/passkey/verify-registration", "/two-factor/enable", "/set-password"]);

// Any write that verifies the email also records that the account was verified once.
const markEverVerified = async (data: Record<string, unknown>) => {
  if (data.emailVerified === true) return { data: { ...data, emailEverVerified: true } };
};

/**
 * The browser that registered an account gets this cookie, bound to the new account. A confirmation link opened in it
 * comes from whoever chose the password, so the password stays. Opened anywhere else, the link only proves control of
 * the address, and the password goes with everything else the registrant added (the owner can set one by resetting).
 */
const registrantCookie = "__Host-osthelia.registrant";
const registrantMaxAge = 24 * 60 * 60;
const registrantValue = (secret: string, subject: string) => createHmac("sha256", secret).update(`registrant:${subject}`).digest("base64url");

/** Whether the request comes from the browser that registered this account. */
export function isRegistrant(request: Request | undefined, secret: string, userId: string) {
  const sent = parseCookies(request?.headers.get("cookie") ?? "").get(registrantCookie);
  if (!sent) return false;
  const expected = Buffer.from(registrantValue(secret, userId));
  const actual = Buffer.from(sent);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export const unverifiedEmailGuards = () => {
  const registered = new WeakMap<Request, string>();
  return {
    id: "osthelia-unverified-email",
    init: () => ({
      options: {
        databaseHooks: {
          user: {
            create: {
              before: markEverVerified,
              after: async (created, ctx) => {
                if (ctx?.path === "/sign-up/email" && ctx.request) registered.set(ctx.request, created.id);
              },
            },
            update: { before: markEverVerified },
          },
        } satisfies BetterAuthOptions["databaseHooks"],
      },
    }),
    hooks: {
      after: [
        {
          matcher: (ctx) => ctx.path === "/sign-up/email",
          handler: createAuthMiddleware(async (ctx) => {
            if (isAPIError(ctx.context.returned)) return;
            // An address that already has an account gets a cookie that looks the same and matches nothing, so the
            // answer still doesn't tell whether the address was registered.
            const userId = ctx.request && registered.get(ctx.request);
            ctx.setCookie(registrantCookie, registrantValue(ctx.context.secret, userId ?? randomUUID()), {
              httpOnly: true,
              secure: true,
              sameSite: "lax",
              path: "/",
              maxAge: registrantMaxAge,
            });
          }),
        },
      ],
      before: [
        {
          matcher: (ctx) => protectedPaths.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const session = await getAuthoritativeSessionFromCtx(ctx);
            if (session && !session.user.emailVerified) {
              throw new APIError("FORBIDDEN", { code: ErrorCode.EMAIL_NOT_VERIFIED, message: "Confirm your email address first" });
            }
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
};

/**
 * Called when the owner of the address first proves control of it (verification or password reset). If no email
 * of the account was ever verified, whoever registered it may have added ways back in: remove passkeys, linked
 * accounts, 2FA, sessions and issued OAuth tokens, and the password too unless `keepPassword` (a reset that just set
 * it, or a confirmation from the browser that registered the account). Imported accounts that set
 * `emailEverVerified` are left alone. The file of a picture taken from a removed account is deleted. Returns whether it
 * cleared the account, which tells the sites too.
 */
export async function clearNeverVerifiedAccount(
  db: Db,
  ctx: ActivityContext,
  userId: string,
  { keepPassword, pictures }: { keepPassword: boolean; pictures?: PictureService },
): Promise<boolean> {
  let dropped: string | null = null;
  const cleared = await db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        image: user.image,
        emailVerified: user.emailVerified,
        emailEverVerified: user.emailEverVerified,
        twoFactorEnabled: user.twoFactorEnabled,
      })
      .from(user)
      .where(eq(user.id, userId))
      .for("update");
    if (!current || current.emailVerified || current.emailEverVerified) return false;

    await tx.delete(passkey).where(eq(passkey.userId, userId));
    const unlinked = await tx
      .delete(account)
      .where(and(eq(account.userId, userId), inArray(account.providerId, socialProviderIds)))
      .returning({
        id: account.id,
        userId: account.userId,
        providerId: account.providerId,
        accountId: account.accountId,
        providerUsername: account.providerUsername,
      });
    if (unlinked.length) {
      const reset = await tx
        .update(user)
        .set({ image: null, imageAccountId: null })
        .where(
          and(
            eq(user.id, userId),
            inArray(
              user.imageAccountId,
              unlinked.map(({ id }) => id),
            ),
          ),
        )
        .returning({ id: user.id });
      if (reset.length) dropped = current.image;
    }
    if (!keepPassword) await tx.delete(account).where(and(eq(account.userId, userId), eq(account.providerId, "credential")));
    await tx.delete(twoFactor).where(eq(twoFactor.userId, userId));
    if (current.twoFactorEnabled) {
      await tx.update(user).set({ twoFactorEnabled: false }).where(eq(user.id, userId));
      await recordActivity(tx, ctx, "two_factor.disabled", userId, userId);
    }
    await tx.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, userId));
    await tx.delete(oauthRefreshToken).where(eq(oauthRefreshToken.userId, userId));
    await tx.delete(session).where(eq(session.userId, userId));
    await queueUserEvent(tx, { type: "sessions.revoked", data: { user_id: userId } });

    for (const removed of unlinked) {
      const provider = socialProviderIds.find((id) => id === removed.providerId)!;
      await recordActivity(tx, ctx, "account.unlinked", userId, userId);
      await queueAccountChange(tx, removed, provider, "account.unlinked");
    }
    return true;
  });
  await pictures?.remove(dropped);
  return cleared;
}
