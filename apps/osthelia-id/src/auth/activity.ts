import { type AccountActivityPage, centralSiteSlug, ErrorCode } from "@osthelia/id-contract";
import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint, createAuthMiddleware, getIP, getOAuthState, isAPIError, sensitiveSessionMiddleware } from "better-auth/api";
import { and, desc, eq, sql } from "drizzle-orm";
import * as z from "zod";
import type { Db } from "../db/index.ts";
import { accountActivity, site, user } from "../db/schema/index.ts";
import { authMethodFor, challengedUser } from "./two-factor.ts";

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];
export type ActivityContext = Partial<Pick<HookContext, "request" | "headers">> & { context: Pick<HookContext["context"], "baseURL" | "options"> };
type ActivityType =
  | "login"
  | "login.failed"
  | "password.changed"
  | "two_factor.enabled"
  | "two_factor.disabled"
  | "two_factor.backup_codes_regenerated"
  | "email.changed"
  | "account.linked"
  | "account.unlinked"
  | "session.upgraded"
  | `admin.${string}`;

export async function recordActivity(
  db: Pick<Db, "insert">,
  ctx: ActivityContext,
  type: ActivityType,
  userId: string | null,
  actorUserId: string | null,
  metadata?: Record<string, unknown>,
) {
  const host = new URL(ctx.context.baseURL).host;
  const baseURL = ctx.context.options.baseURL;
  const central = typeof baseURL === "object" && baseURL.fallback ? new URL(baseURL.fallback).host : null;
  const headers = ctx.request?.headers ?? ctx.headers;
  await db.insert(accountActivity).values({
    type,
    userId,
    actorUserId,
    metadata,
    ipAddress: headers?.has("x-forwarded-for") ? getIP(headers, ctx.context.options) : null,
    siteId: sql`(SELECT id FROM ${site} WHERE ${site.host} = ${host} OR
      (${host} = ${central} AND ${site.slug} = ${centralSiteSlug})
      ORDER BY (${site.host} = ${host}) DESC LIMIT 1)`,
  });
}

const pageQuery = {
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.uuid().optional(),
};
const ownQuery = z.object(pageQuery);
const adminQuery = z.object({ ...pageQuery, user_id: z.uuid().optional() });

async function readActivity(db: Db, { before, limit }: z.infer<typeof ownQuery>, userId?: string): Promise<AccountActivityPage> {
  const forUser = userId === undefined ? undefined : eq(accountActivity.userId, userId);
  const position = before
    ? db
        .select({ createdAt: accountActivity.createdAt, id: accountActivity.id })
        .from(accountActivity)
        .where(and(eq(accountActivity.id, before), forUser))
    : undefined;
  const rows = await db
    .select({
      id: accountActivity.id,
      type: accountActivity.type,
      user_id: accountActivity.userId,
      actor_user_id: accountActivity.actorUserId,
      site_id: accountActivity.siteId,
      ip_address: accountActivity.ipAddress,
      created_at: accountActivity.createdAt,
    })
    .from(accountActivity)
    .where(and(forUser, position && sql`(${accountActivity.createdAt}, ${accountActivity.id}) < (${position})`))
    .orderBy(desc(accountActivity.createdAt), desc(accountActivity.id))
    .limit(limit + 1);
  const entries = rows.slice(0, limit).map((row) => ({ ...row, created_at: row.created_at.toISOString() }));
  return { entries, next_cursor: rows.length > limit ? entries.at(-1)!.id : null };
}

async function logSignIn(db: Db, ctx: HookContext) {
  const newSession = ctx.context.newSession;
  const path = ctx.path;
  const factor = path === "/two-factor/verify-totp" || path === "/two-factor/verify-backup-code";
  const method = authMethodFor(path);
  const oauth = path === "/callback/:id" && ctx.request?.method !== "POST";
  const result = ctx.context.returned;
  const failure = isAPIError(result) ? result.body?.code : undefined;

  if (newSession && (method || path === "/verify-email")) {
    // A verification or enrollment can refresh the session cookie for an already signed-in user.
    if ((factor || path === "/verify-email") && ctx.context.session?.user.id === newSession.user.id) return;
    if (failure) return;
    await recordActivity(db, ctx, "login", newSession.user.id, newSession.user.id);
  } else if (path === "/sign-in/email" && failure === ErrorCode.INVALID_EMAIL_OR_PASSWORD) {
    const email: unknown = ctx.body?.email;
    const candidate = typeof email === "string" ? await ctx.context.internalAdapter.findUserByEmail(email.toLowerCase()) : null;
    await recordActivity(db, ctx, "login.failed", candidate?.user.id ?? null, null);
  } else if (path === "/sign-in/username" && failure === ErrorCode.INVALID_USERNAME_OR_PASSWORD) {
    const username: unknown = ctx.body?.username;
    const [candidate] = typeof username === "string" ? await db.select({ id: user.id }).from(user).where(eq(user.username, username.toLowerCase())) : [];
    await recordActivity(db, ctx, "login.failed", candidate?.id ?? null, null);
  } else if (factor && !ctx.context.session && (failure === ErrorCode.INVALID_CODE || failure === ErrorCode.INVALID_BACKUP_CODE)) {
    const userId = await challengedUser(ctx);
    if (userId) await recordActivity(db, ctx, "login.failed", userId, null);
  } else if (path === "/passkey/verify-authentication" && (failure === ErrorCode.PASSKEY_NOT_FOUND || failure === ErrorCode.AUTHENTICATION_FAILED)) {
    await recordActivity(db, ctx, "login.failed", null, null);
  } else if (oauth && isAPIError(result) && result.statusCode === 302) {
    // Only callbacks with a validated sign-in state represent an actual attempt.
    const state = await getOAuthState();
    if (state && !state.link) await recordActivity(db, ctx, "login.failed", null, null);
  }
}

const emailChangePaths = new Set(["/verify-email", "/change-email"]);
const auditedActions = new Map<string, ActivityType>([
  ["/change-password", "password.changed"],
  ["/set-password", "password.changed"],
  ["/two-factor/generate-backup-codes", "two_factor.backup_codes_regenerated"],
  ["/admin/oauth2/create-client", "admin.oauth_client.created"],
  ["/admin/oauth2/update-client", "admin.oauth_client.updated"],
  ["/oauth2/create-client", "admin.oauth_client.created"],
  ["/oauth2/update-client", "admin.oauth_client.updated"],
  ["/oauth2/delete-client", "admin.oauth_client.deleted"],
  ["/oauth2/client/rotate-secret", "admin.oauth_client.secret_rotated"],
]);

export function accountActivityPlugin(db: Db) {
  const emailChanges = new WeakSet<object>();
  const databaseHooks = {
    user: {
      update: {
        before: async (data, ctx) => {
          if (ctx && emailChangePaths.has(ctx.path) && typeof data.email === "string") emailChanges.add(ctx.context);
        },
        after: async (updated, ctx) => {
          if (!ctx) return;
          if (emailChanges.delete(ctx.context)) {
            await recordActivity(db, ctx, "email.changed", updated.id, updated.id);
          } else if (ctx.path === "/two-factor/verify-totp" || ctx.path === "/two-factor/enable") {
            await recordActivity(db, ctx, "two_factor.enabled", updated.id, updated.id);
          } else if (ctx.path === "/two-factor/disable") {
            await recordActivity(db, ctx, "two_factor.disabled", updated.id, updated.id);
          }
        },
      },
    },
  } satisfies BetterAuthOptions["databaseHooks"];

  return {
    id: "osthelia-account-activity",
    init: () => ({ options: { databaseHooks } }),
    endpoints: {
      listAccountActivity: createAuthEndpoint("/account/activity", { method: "GET", query: ownQuery, use: [sensitiveSessionMiddleware] }, async (ctx) => {
        ctx.setHeader("cache-control", "private, no-store");
        return ctx.json(await readActivity(db, ctx.query, ctx.context.session.user.id));
      }),
      listAdminActivity: createAuthEndpoint("/admin/activity", { method: "GET", query: adminQuery, use: [sensitiveSessionMiddleware] }, async (ctx) => {
        // The admin guard has checked the host, the admin role and the sign-in method.
        ctx.setHeader("cache-control", "private, no-store");
        return ctx.json(await readActivity(db, ctx.query, ctx.query.user_id));
      }),
    },
    hooks: {
      after: [
        {
          matcher: (ctx) => Boolean(ctx.path && (authMethodFor(ctx.path) || ctx.path === "/verify-email")),
          handler: createAuthMiddleware((ctx) => logSignIn(db, ctx)),
        },
        {
          matcher: (ctx) => ctx.path !== undefined && auditedActions.has(ctx.path),
          handler: createAuthMiddleware(async (ctx) => {
            const actor = ctx.context.session?.user.id;
            const type = auditedActions.get(ctx.path);
            const returned = ctx.context.returned;
            if (!actor || !type || isAPIError(returned)) return;
            if (!type.startsWith("admin.")) return recordActivity(db, ctx, type, actor, actor);
            const clientId: unknown = ctx.body?.client_id ?? (returned as { client_id?: unknown } | undefined)?.client_id;
            await recordActivity(db, ctx, type, null, actor, typeof clientId === "string" ? { client_id: clientId } : undefined);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
