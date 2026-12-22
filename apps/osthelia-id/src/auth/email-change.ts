import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { and, eq, like, ne } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { session, verification } from "../db/schema/index.ts";
import { queueUserEvent } from "../webhooks/queue.ts";
import { revokeOAuthTokens } from "./oauth-tokens.ts";

/**
 * The old and the new address in the token of an email change link, or nothing for any other token. Only read, not
 * checked: Better Auth checks the token before it changes the address.
 */
export function emailChangeOf(token: unknown): { from: string; to: string } | undefined {
  if (typeof token !== "string") return undefined;
  try {
    const payload: unknown = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString());
    if (typeof payload !== "object" || payload === null) return undefined;
    const { email, updateTo } = payload as Record<string, unknown>;
    return typeof email === "string" && typeof updateTo === "string" ? { from: email, to: updateTo } : undefined;
  } catch {
    return undefined;
  }
}

/** Password reset links sent to the previous address must stop working once the email changes. */
export async function revokeResetLinks(db: Pick<Db, "delete">, userId: string) {
  await db.delete(verification).where(and(eq(verification.value, userId), like(verification.identifier, "reset-password:%")));
}

/**
 * Once the link sent to the new address changes it, every other session of the account ends, and the old address
 * is told. The browser that opened the link keeps its session, if it has one.
 */
export const emailChangeFollowUp = (db: Db, notifyOldAddress: (to: { email: string }, request?: Request) => Promise<void>) =>
  ({
    id: "osthelia-email-change",
    init: () => ({
      options: {
        databaseHooks: {
          user: {
            update: {
              after: async (updated, ctx) => {
                if (ctx?.path !== "/verify-email") return;
                const change = emailChangeOf(ctx.query?.token);
                if (!change || updated.email !== change.to) return;

                await revokeResetLinks(db, updated.id);
                await revokeOAuthTokens(db, { userId: updated.id });
                const kept = ctx.context.session?.session.id;
                const revoked = await db
                  .delete(session)
                  .where(and(eq(session.userId, updated.id), kept === undefined ? undefined : ne(session.id, kept)))
                  .returning({ id: session.id });
                if (revoked.length) await queueUserEvent(db, { type: "sessions.revoked", data: { user_id: updated.id } });
                await ctx.context.runInBackgroundOrAwait(notifyOldAddress({ email: change.from }, ctx.request));
              },
            },
          },
        } satisfies BetterAuthOptions["databaseHooks"],
      },
    }),
  }) satisfies BetterAuthPlugin;
