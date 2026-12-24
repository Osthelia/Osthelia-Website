import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getAuthoritativeSessionFromCtx } from "better-auth/api";
import { ADMIN_FRESH_AGE_MS, ErrorCode } from "@osthelia/id-contract";
import { constantTimeEqual, generateRandomString, symmetricDecrypt } from "better-auth/crypto";
import { TWO_FACTOR_ERROR_CODES } from "better-auth/plugins";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { account, ostheliaAdmin, passkey, twoFactor, user, userGroup } from "../db/schema/index.ts";

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

/** Ten codes shaped `xxxxx-xxxxx`, lowercase like GC-Stats' codes, so typed codes can be lowercased before the exact compare. */
export const generateBackupCodes = () =>
  Array.from({ length: 10 }, () => generateRandomString(10, "a-z", "0-9")).map((code) => `${code.slice(0, 5)}-${code.slice(5)}`);

// The two-factor plugin's TOTP settings (its defaults): 6 digits, 30-second steps, one step of drift either way.
const period = 30;
const drift = 1;

export type AuthMethod = "password" | "social" | "passkey" | "totp" | "backup_code";

/** How a session created on this path signed the user in. Sessions created anywhere else get null. */
export function authMethodFor(path: string): AuthMethod | null {
  if (path === "/sign-in/email" || path === "/sign-in/username" || path === "/sign-up/email") return "password";
  if (path === "/sign-in/social" || path.startsWith("/callback/")) return "social";
  if (path === "/passkey/verify-authentication") return "passkey";
  if (path === "/two-factor/verify-totp") return "totp";
  if (path === "/two-factor/verify-backup-code") return "backup_code";
  return null;
}

// A password sign-in on a trusted device skips the code, so it stays `password` and doesn't count.
const strongMethods = new Set<string>(["passkey", "totp", "backup_code"]);

/** Whether a session signed in with 2FA or a passkey, as Osthelia admins and members of any group must. */
export const isStrongAuth = (authMethod: string | null | undefined) => strongMethods.has(authMethod ?? "");

/**
 * Whether a session signed in with 2FA or a passkey that the account still has. Once 2FA is reset or turned off, or
 * the last passkey removed, the session no longer counts as strong, however long it still lives.
 */
export async function hasStrongAuth(db: Db, userId: string, authMethod: string | null | undefined) {
  if (!isStrongAuth(authMethod)) return false;
  if (authMethod === "passkey") return (await db.$count(passkey, eq(passkey.userId, userId))) > 0;
  const [found] = await db.select({ enabled: user.twoFactorEnabled }).from(user).where(eq(user.id, userId));
  return found?.enabled === true;
}

/** Whether the account has 2FA or a passkey at all, which admins and group members need before they get their rights. */
export async function hasEnrolledFactor(db: Pick<Db, "select" | "$count">, userId: string) {
  const [found] = await db.select({ enabled: user.twoFactorEnabled }).from(user).where(eq(user.id, userId));
  return found?.enabled === true || (await db.$count(passkey, eq(passkey.userId, userId))) > 0;
}

/** The user a TOTP code is checked for, found the way the two-factor plugin finds it: the session, else the sign-in challenge. */
export async function challengedUser(ctx: HookContext) {
  const session = await getAuthoritativeSessionFromCtx(ctx);
  if (session) return session.user.id;
  const challenge = await ctx.getSignedCookie(ctx.context.createAuthCookie("two_factor").name, ctx.context.secret);
  if (!challenge) return undefined;
  const verification = await ctx.context.internalAdapter.findVerificationValue(challenge);
  return verification && verification.expiresAt > new Date() ? verification.value : undefined;
}

/** The TOTP key as the plugin derives it. Imported secrets are stored as `base32:<secret>`. */
async function totpKey(ctx: Pick<HookContext, "context">, stored: string): Promise<string | Uint8Array> {
  const secret = await symmetricDecrypt({ key: ctx.context.secretConfig, data: stored });
  return secret.startsWith("base32:") ? base32.decode(secret.slice("base32:".length).toUpperCase()) : secret;
}

/** The newest time step within the plugin's drift whose code matches, if any. */
async function matchingStep(key: string | Uint8Array, code: string) {
  const otp = createOTP(key, { period });
  const now = Math.floor(Date.now() / (period * 1000));
  let matched: number | undefined;
  for (let step = now - drift; step <= now + drift; step++) {
    if (constantTimeEqual(await otp.hotp(step), code)) matched = step;
  }
  return matched;
}

/**
 * Claims the time step of the user's TOTP code, so each code works once. The update only succeeds for a step
 * newer than the last one, so two requests racing with the same code can't both pass.
 */
export async function claimTotpCode(db: Db, ctx: Pick<HookContext, "context">, userId: string, code: string) {
  const [row] = await db.select({ id: twoFactor.id, secret: twoFactor.secret }).from(twoFactor).where(eq(twoFactor.userId, userId));
  if (!row) return "no-match";
  const step = await matchingStep(await totpKey(ctx, row.secret), code);
  if (step === undefined) return "no-match";
  const claimed = await db
    .update(twoFactor)
    .set({ lastTotpStep: step })
    .where(and(eq(twoFactor.id, row.id), or(isNull(twoFactor.lastTotpStep), lt(twoFactor.lastTotpStep, step))))
    .returning({ id: twoFactor.id });
  return claimed.length > 0 ? "claimed" : "used";
}

/**
 * Claims the code's time step before the plugin checks the code. Codes that match no step are left to the
 * plugin, which rejects them and counts the failure.
 */
async function claimTotpStep(db: Db, ctx: HookContext) {
  const code: unknown = ctx.body?.code;
  if (typeof code !== "string") return;
  const userId = await challengedUser(ctx);
  if (!userId) return;
  if ((await claimTotpCode(db, ctx, userId, code)) === "used") throw APIError.from("UNAUTHORIZED", TWO_FACTOR_ERROR_CODES.INVALID_CODE);
}

// Every route that adds, reveals or removes a sign-in factor.
const factorPaths = new Set([
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/delete-passkey",
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/get-totp-uri",
  "/two-factor/generate-backup-codes",
]);

/**
 * Admins and group members who already have a factor must have signed in with it to change their factors. Otherwise a
 * password alone would be enough to add a passkey and gain their rights.
 */
async function requireStrongFactorChange(db: Db, ctx: HookContext) {
  const current = await getAuthoritativeSessionFromCtx(ctx);
  if (!current) return;
  const userId = current.user.id;
  const privileged = (await db.$count(ostheliaAdmin, eq(ostheliaAdmin.userId, userId))) > 0 || (await db.$count(userGroup, eq(userGroup.userId, userId))) > 0;
  if (!privileged) return;
  if ((await hasEnrolledFactor(db, userId)) && !(await hasStrongAuth(db, userId, current.session.authMethod as string | null | undefined))) {
    throw new APIError("FORBIDDEN", { code: ErrorCode.TWO_FACTOR_REQUIRED, message: "Sign in with two-factor authentication or a passkey" });
  }
}

// Routes that ask for the password, which an account without one cannot give.
const passwordPaths = new Set(["/two-factor/enable", "/two-factor/disable", "/two-factor/get-totp-uri", "/two-factor/generate-backup-codes"]);

/** Without a password to confirm with, the sign-in itself has to be recent. */
async function requireRecentWithoutPassword(db: Db, ctx: HookContext) {
  const current = await getAuthoritativeSessionFromCtx(ctx);
  if (!current) return;
  const passwords = await db.$count(account, and(eq(account.userId, current.user.id), eq(account.providerId, "credential")));
  if (passwords === 0 && Date.now() - new Date(current.session.createdAt).getTime() >= ADMIN_FRESH_AGE_MS) {
    throw new APIError("FORBIDDEN", { code: ErrorCode.SESSION_NOT_FRESH, message: "Sign in again to make changes" });
  }
}

export const maxPasskeyNameLength = 64;

/** Our additions to the two-factor plugin: protected factor changes, TOTP replay protection and forgiving backup code input. */
export const twoFactorGuards = (db: Db) =>
  ({
    id: "osthelia-two-factor",
    hooks: {
      before: [
        {
          matcher: (ctx) => factorPaths.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            await requireStrongFactorChange(db, ctx);
            if (passwordPaths.has(ctx.path)) await requireRecentWithoutPassword(db, ctx);
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/passkey/verify-registration",
          handler: createAuthMiddleware(async (ctx) => {
            const name: unknown = ctx.body?.name;
            if (typeof name === "string" && name.length > maxPasskeyNameLength) {
              throw new APIError("BAD_REQUEST", { code: ErrorCode.VALIDATION_ERROR, message: "The passkey name is too long" });
            }
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/two-factor/verify-totp",
          handler: createAuthMiddleware(async (ctx) => {
            await claimTotpStep(db, ctx);
          }),
        },
        {
          // The plugin compares backup codes exactly.
          matcher: (ctx) => ctx.path === "/two-factor/verify-backup-code",
          handler: createAuthMiddleware(async (ctx) => {
            const code: unknown = ctx.body?.code;
            if (typeof code === "string") return { context: { body: { ...ctx.body, code: code.trim().toLowerCase() } } };
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
