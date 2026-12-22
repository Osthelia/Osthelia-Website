import { randomUUID } from "node:crypto";
import { ErrorCode } from "@osthelia/id-contract";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { and, eq, gt, gte, sql } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { rateLimit, user } from "../db/schema/index.ts";

/** Failed password sign-ins in a row that lock an email address, and for how long: the two-factor plugin's lockout. */
export const maxFailedSignIns = 10;
export const signInLockMs = 15 * 60 * 1000;

// Kept by email address, whether it has an account or not, so a lock doesn't tell which addresses have one.
const keyOf = (email: unknown) => (typeof email === "string" ? `sign-in-failures|${email.toLowerCase()}` : undefined);

/** The code each password sign-in answers a wrong email, username or password with. */
const failureCodes = new Map<string | undefined, string>([
  ["/sign-in/email", ErrorCode.INVALID_EMAIL_OR_PASSWORD],
  ["/sign-in/username", ErrorCode.INVALID_USERNAME_OR_PASSWORD],
]);

const isSignIn = (ctx: { path?: string }) => failureCodes.has(ctx.path);

/**
 * A username counts against the email address of its account, so both sign-ins share one count. A username nobody
 * has is counted by itself; usernames have no `@`, so it never shares a count with an address.
 */
async function keyFor(db: Db, ctx: { path?: string; body?: Record<string, unknown> }) {
  if (ctx.path === "/sign-in/email") return keyOf(ctx.body?.email);
  const username = ctx.body?.username;
  if (typeof username !== "string") return undefined;
  const [owner] = await db.select({ email: user.email }).from(user).where(eq(user.username, username.toLowerCase()));
  return keyOf(owner?.email ?? username);
}

/**
 * Locks password sign-in, by email or by username, for an email address after `maxFailedSignIns` failures in a row, each less than
 * `signInLockMs` after the one before, until `signInLockMs` after the last. A successful sign-in starts the count over.
 * The per-IP rate limits don't stop guesses spread over many addresses; this does.
 *
 * The counts live in the rate limit table. Their `last_request` holds the time they stop counting, not the time of
 * the last failure, so that the rate limiter (which drops rows a minute past their `last_request`) keeps them.
 */
export const signInLockout = (db: Db) =>
  ({
    id: "osthelia-sign-in-lockout",
    hooks: {
      before: [
        {
          matcher: isSignIn,
          handler: createAuthMiddleware(async (ctx) => {
            const key = await keyFor(db, ctx);
            if (!key) return;
            const now = Date.now();
            const [locked] = await db
              .select({ until: rateLimit.lastRequest })
              .from(rateLimit)
              .where(and(eq(rateLimit.key, key), gte(rateLimit.count, maxFailedSignIns), gt(rateLimit.lastRequest, now)));
            if (!locked) return;
            throw new APIError(
              "TOO_MANY_REQUESTS",
              { code: ErrorCode.RATE_LIMITED, message: "Too many failed sign-ins. Try again later." },
              { "X-Retry-After": String(Math.ceil((locked.until - now) / 1000)) },
            );
          }),
        },
      ],
      after: [
        {
          matcher: isSignIn,
          handler: createAuthMiddleware(async (ctx) => {
            const key = await keyFor(db, ctx);
            if (!key) return;
            const returned = ctx.context.returned;
            if (!isAPIError(returned)) {
              await db.delete(rateLimit).where(eq(rateLimit.key, key));
              return;
            }
            if (returned.body?.code !== failureCodes.get(ctx.path)) return;
            const now = Date.now();
            await db
              .insert(rateLimit)
              .values({ id: randomUUID(), key, count: 1, lastRequest: now + signInLockMs })
              .onConflictDoUpdate({
                target: rateLimit.key,
                set: {
                  count: sql`CASE WHEN ${rateLimit.lastRequest} > ${now} THEN ${rateLimit.count} + 1 ELSE 1 END`,
                  lastRequest: now + signInLockMs,
                },
              });
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
