import { ErrorCode } from "@osthelia/id-contract";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import type { UsernameOptions } from "better-auth/plugins";
import { sql } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { user } from "../db/schema/index.ts";

/**
 * The username rules, for the username plugin and for the account API. The plugin stores `username` lowercased, for
 * lookups, and the username as the user typed it in `displayUsername`.
 */
export const usernameRules = {
  minUsernameLength: 3,
  maxUsernameLength: 32,
  usernameValidator: (username: string) => /^[a-zA-Z0-9_-]+$/.test(username),
} satisfies UsernameOptions;

export const usernameProblems = {
  [ErrorCode.MISSING_FIELD]: "Username is required",
  [ErrorCode.USERNAME_TOO_SHORT]: `Username must be at least ${usernameRules.minUsernameLength} characters`,
  [ErrorCode.USERNAME_TOO_LONG]: `Username must be at most ${usernameRules.maxUsernameLength} characters`,
  [ErrorCode.INVALID_USERNAME]: "Username may only contain letters, digits, _ and -",
} as const;

/** What breaks the rules in a username, checked the way the plugin checks it. */
export function usernameProblem(username: unknown): keyof typeof usernameProblems | undefined {
  if (typeof username !== "string" || !username) return ErrorCode.MISSING_FIELD;
  if (username.length < usernameRules.minUsernameLength) return ErrorCode.USERNAME_TOO_SHORT;
  if (username.length > usernameRules.maxUsernameLength) return ErrorCode.USERNAME_TOO_LONG;
  if (!usernameRules.usernameValidator(username)) return ErrorCode.INVALID_USERNAME;
}

export const usernameTaken = () => new APIError("UNPROCESSABLE_ENTITY", { code: ErrorCode.USERNAME_IS_ALREADY_TAKEN, message: "Username is already taken" });

/** The ID of the user who has this username in any case. */
export async function usernameOwner(db: Db, username: string): Promise<string | undefined> {
  const [owner] = await db
    .select({ id: user.id })
    .from(user)
    .where(sql`lower(${user.username}) = lower(${username})`)
    .limit(1);
  return owner?.id;
}

const usernamePaths = new Set(["/sign-up/email", "/update-user", "/sign-in/username", "/is-username-available"]);
const profilePaths = new Set(["/sign-up/email", "/update-user"]);

/**
 * Prepares the request body for the username plugin, whose checks see the body as it was sent, so this must come
 * before the plugin. Usernames are trimmed, and registration needs one. `displayUsername` is always the username as
 * sent, never a name of its own.
 *
 * On registration and profile updates the username is also checked here, before the plugin's own checks, so these
 * routes keep their answers: our messages, and 422 for a taken username where the plugin answers 400.
 *
 * Answers that carry a user (sign-in, sign-up, profile updates, 2FA and passkey sign-in, …) show the username as typed
 * under `username`, as the session and the profile API do, instead of the plugin's lowercased lookup form.
 */
export const usernameHooks = (db: Db) =>
  ({
    id: "osthelia-username",
    hooks: {
      before: [
        {
          matcher: (ctx) => usernamePaths.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const body = ctx.body as Record<string, unknown> | undefined;
            if (!body) return;
            if (typeof body.username === "string") body.username = body.username.trim();
            if (!profilePaths.has(ctx.path)) return;
            const signUp = ctx.path === "/sign-up/email";
            if (body.username === undefined && !signUp) {
              delete body.displayUsername;
              return;
            }
            // Without a session the update route refuses on its own.
            const ownId = signUp ? undefined : (await getSessionFromCtx(ctx))?.user.id;
            if (!signUp && !ownId) return;

            const problem = usernameProblem(body.username);
            if (problem) throw new APIError("BAD_REQUEST", { code: problem, message: usernameProblems[problem] });
            const owner = await usernameOwner(db, body.username as string);
            if (owner && owner !== ownId) throw usernameTaken();
            body.displayUsername = body.username;
          }),
        },
      ],
      after: [
        {
          matcher: () => true,
          handler: createAuthMiddleware(async (ctx) => {
            const returned = ctx.context.returned as { user?: unknown } | null | undefined;
            if (isAPIError(returned) || typeof returned?.user !== "object" || returned.user === null) return;
            const user = returned.user as Record<string, unknown>;
            if ("displayUsername" in user) ctx.context.returned = { ...returned, user: { ...user, username: user.displayUsername } };
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
