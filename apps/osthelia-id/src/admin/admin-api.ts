import { createHash, randomBytes } from "node:crypto";
import {
  ADMIN_FRESH_AGE_MS,
  type AdminOAuthClient,
  type AdminSite,
  type AdminUser,
  type AdminUserDetail,
  centralSiteSlug,
  ErrorCode,
  type OrganizationClaim,
  type OstheliaAdmin,
  type SocialProvider,
  WEBHOOK_SECRET_PREFIX,
} from "@osthelia/id-contract";
import type { BetterAuthPlugin } from "better-auth";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  getAuthoritativeSessionFromCtx,
  sendVerificationEmailFn,
  sensitiveSessionMiddleware,
} from "better-auth/api";
import { deleteSessionCookie } from "better-auth/cookies";
import { and, asc, desc, eq, gt, ilike, inArray, ne, or, sql } from "drizzle-orm";
import * as z from "zod";
import { recordActivity } from "../auth/activity.ts";
import { revokeDisallowedTokens } from "../auth/client-access.ts";
import { revokeResetLinks } from "../auth/email-change.ts";
import { hasEnrolledFactor, hasStrongAuth } from "../auth/two-factor.ts";
import { type Db, isUniqueViolation, type Transaction } from "../db/index.ts";
import {
  account,
  group,
  oauthClient,
  oauthClientGroup,
  oauthConsent,
  organization,
  organizationClaim,
  organizationSite,
  ostheliaAdmin,
  passkey,
  session,
  site,
  twoFactor,
  user,
  userGroup,
  userSite,
} from "../db/schema/index.ts";
import { isSecureUrl } from "../host.ts";
import { queueSnapshot } from "../organizations/hooks.ts";
import { addFirstOwner, decideClaim } from "../organizations/service.ts";
import { badInput, deleteUser, revokeSessions, text } from "../profile/account-api.ts";
import type { PictureService } from "../profile/pictures.ts";
import { queueProfileUpdate, socialProviderIds } from "../profile/profiles.ts";

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

const noUser = () => new APIError("NOT_FOUND", { code: ErrorCode.USER_NOT_FOUND, message: "User not found" });
const notFound = () => new APIError("NOT_FOUND", { code: ErrorCode.NOT_FOUND, message: "Not found" });

/**
 * Every `/admin` path, ours and the plugins', is only served on the central host, and only to an Osthelia admin whose
 * session was created there with 2FA or a passkey that the admin still has. Changes also need a sign-in within the
 * last hour. Checked on every request against the stored session.
 */
async function requireStrongAdmin(db: Db, centralUrl: URL, optionalTwoFactor: boolean, ctx: HookContext) {
  if (new URL(ctx.context.baseURL).host !== centralUrl.host) throw notFound();
  const current = await getAuthoritativeSessionFromCtx(ctx);
  // A session created on a site never counts here, whatever its sign-in method.
  if (!current || current.session.siteId !== null) throw APIError.from("UNAUTHORIZED", { code: ErrorCode.UNAUTHORIZED, message: "Unauthorized" });
  const [admin] = await db.select({ id: ostheliaAdmin.userId }).from(ostheliaAdmin).where(eq(ostheliaAdmin.userId, current.user.id));
  if (!admin) throw new APIError("FORBIDDEN", { code: ErrorCode.NOT_ADMIN, message: "Osthelia admin required" });
  if (!optionalTwoFactor && !(await hasStrongAuth(db, current.user.id, current.session.authMethod))) {
    throw new APIError("FORBIDDEN", { code: ErrorCode.TWO_FACTOR_REQUIRED, message: "Sign in with two-factor authentication or a passkey" });
  }
  if ((ctx.request?.method ?? ctx.method) !== "GET") requireFreshAdminSession(current.session.createdAt);
}

/** Refuses a change from a session signed in more than an hour ago: the admin signs in again first. */
export function requireFreshAdminSession(createdAt: unknown) {
  const signedInAt = createdAt instanceof Date || typeof createdAt === "string" ? new Date(createdAt).getTime() : NaN;
  if (!(Date.now() - signedInAt < ADMIN_FRESH_AGE_MS)) {
    throw new APIError("FORBIDDEN", { code: ErrorCode.SESSION_NOT_FRESH, message: "Sign in again to make changes" });
  }
}

/** Locks the user's row for the rest of the transaction. */
async function lockUser(tx: Transaction, id: string) {
  const [found] = await tx.select({ id: user.id }).from(user).where(eq(user.id, id)).for("update");
  if (!found) throw noUser();
}

const userInput = z.strictObject({ user_id: text(128).min(1) });

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const input = schema.safeParse(body);
  if (!input.success) throw badInput(input.error);
  return input.data;
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (character) => `\\${character}`);

async function searchUsers(db: Db, query: string | undefined, limit: number): Promise<AdminUser[]> {
  const pattern = query ? `%${escapeLike(query)}%` : undefined;
  const rows = await db
    .select({
      id: user.id,
      email: user.email,
      email_verified: user.emailVerified,
      name: user.name,
      username: user.displayUsername,
      two_factor_enabled: user.twoFactorEnabled,
      osthelia_admin: sql<boolean>`${ostheliaAdmin.userId} IS NOT NULL`,
      created_at: user.createdAt,
    })
    .from(user)
    .leftJoin(ostheliaAdmin, eq(ostheliaAdmin.userId, user.id))
    .where(query && pattern ? or(eq(user.id, query), ilike(user.email, pattern), ilike(user.username, pattern), ilike(user.name, pattern)) : undefined)
    .orderBy(desc(user.createdAt), desc(user.id))
    .limit(limit);
  return rows.map((row) => ({ ...row, two_factor_enabled: row.two_factor_enabled ?? false, created_at: row.created_at.toISOString() }));
}

/** Pending claims first, then the latest decided ones. */
async function listClaims(db: Db): Promise<OrganizationClaim[]> {
  const rows = await db
    .select({
      id: organizationClaim.id,
      organization: { id: organization.id, slug: organization.slug, name: organization.name },
      user: { id: user.id, name: user.name, email: user.email },
      site: site.name,
      proof_url: organizationClaim.proofUrl,
      message: organizationClaim.message,
      status: organizationClaim.status,
      created_at: organizationClaim.createdAt,
    })
    .from(organizationClaim)
    .innerJoin(organization, eq(organization.id, organizationClaim.organizationId))
    .innerJoin(user, eq(user.id, organizationClaim.userId))
    .leftJoin(site, eq(site.id, organizationClaim.siteId))
    .orderBy(sql`${organizationClaim.status} <> 'pending'`, desc(organizationClaim.createdAt))
    .limit(200);
  return rows.map((row) => ({ ...row, created_at: row.created_at.toISOString() }));
}

async function readUserDetail(db: Db, id: string): Promise<AdminUserDetail> {
  const [found] = await db
    .select({
      id: user.id,
      email: user.email,
      email_verified: user.emailVerified,
      name: user.name,
      username: user.displayUsername,
      picture: user.image,
      pronouns: user.pronouns,
      bio: user.bio,
      two_factor_enabled: user.twoFactorEnabled,
      osthelia_admin: sql<boolean>`${ostheliaAdmin.userId} IS NOT NULL`,
      created_at: user.createdAt,
    })
    .from(user)
    .leftJoin(ostheliaAdmin, eq(ostheliaAdmin.userId, user.id))
    .where(eq(user.id, id));
  if (!found) throw noUser();
  const [linked, password, passkeys, sessions, consents, groups, sites] = await Promise.all([
    db
      .select({ provider: account.providerId, id: account.accountId, username: account.providerUsername, linked_at: account.createdAt })
      .from(account)
      .where(and(eq(account.userId, id), inArray(account.providerId, socialProviderIds)))
      .orderBy(asc(account.providerId), asc(account.accountId)),
    db.$count(account, and(eq(account.userId, id), eq(account.providerId, "credential"))),
    db.$count(passkey, eq(passkey.userId, id)),
    db.$count(session, and(eq(session.userId, id), gt(session.expiresAt, new Date()))),
    db
      .select({
        client_id: oauthConsent.clientId,
        client_name: oauthClient.name,
        logo_uri: oauthClient.icon,
        scopes: oauthConsent.scopes,
        granted_at: oauthConsent.createdAt,
      })
      .from(oauthConsent)
      .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .where(eq(oauthConsent.userId, id))
      .orderBy(desc(oauthConsent.createdAt)),
    db
      .select({ id: group.id, slug: group.slug, added_at: userGroup.addedAt })
      .from(userGroup)
      .innerJoin(group, eq(group.id, userGroup.groupId))
      .where(eq(userGroup.userId, id))
      .orderBy(asc(group.slug)),
    db
      .select({ id: site.id, name: site.name, last_seen_at: userSite.lastSeenAt })
      .from(userSite)
      .innerJoin(site, eq(site.id, userSite.siteId))
      .where(eq(userSite.userId, id))
      .orderBy(desc(userSite.lastSeenAt)),
  ]);
  return {
    ...found,
    two_factor_enabled: found.two_factor_enabled ?? false,
    created_at: found.created_at.toISOString(),
    has_password: password > 0,
    passkey_count: passkeys,
    active_session_count: sessions,
    linked_accounts: linked.map((row) => ({ ...row, provider: row.provider as SocialProvider, linked_at: row.linked_at.toISOString() })),
    oauth_consents: consents.map((row) => ({ ...row, granted_at: row.granted_at.toISOString() })),
    groups: groups.map((row) => ({ ...row, added_at: row.added_at.toISOString() })),
    sites: sites.map((row) => ({ ...row, last_seen_at: row.last_seen_at.toISOString() })),
  };
}

const host = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9.-]{1,253}(:\d{1,5})?$/);
const url = z
  .url({ protocol: /^https?$/ })
  .max(2048)
  .refine((value) => isSecureUrl(new URL(value)), "Must be an https URL");
const origin = url.refine((value) => new URL(value).origin === value, "Must be an origin without a path");
const urlMap = z.record(text(64).min(1), url);
const siteFields = {
  host,
  slug: z.string().regex(/^[a-z0-9-]{1,64}$/),
  name: text(255).min(1),
  home_url: url,
  page_urls: urlMap,
  email_from: z.email().max(320),
  email_branding: z.record(text(64).min(1), text(2048)),
  locales: z.array(text(35).min(1)).max(50),
  default_locale: text(35).min(1),
  legal_links: urlMap,
  allowed_redirect_origins: z.array(origin).max(50),
  webhook_url: url.nullable(),
  service_scopes: z.array(text(64).min(1)).max(50),
};
const createSiteInput = z.strictObject(siteFields).partial({
  page_urls: true,
  email_branding: true,
  locales: true,
  legal_links: true,
  allowed_redirect_origins: true,
  webhook_url: true,
  service_scopes: true,
});
const updateSiteInput = z.strictObject({
  id: text(128).min(1),
  update: z
    .strictObject(siteFields)
    .partial()
    .refine((update) => Object.keys(update).length > 0),
});

type SiteInput = Partial<z.infer<typeof createSiteInput>>;

function siteColumns(input: SiteInput): Partial<typeof site.$inferInsert> {
  return {
    host: input.host,
    slug: input.slug,
    name: input.name,
    homeUrl: input.home_url,
    pageUrls: input.page_urls,
    emailFrom: input.email_from,
    emailBranding: input.email_branding,
    locales: input.locales,
    defaultLocale: input.default_locale,
    legalLinks: input.legal_links,
    allowedRedirectOrigins: input.allowed_redirect_origins,
    webhookUrl: input.webhook_url,
    serviceScopes: input.service_scopes,
  };
}

function toAdminSite(row: typeof site.$inferSelect): AdminSite {
  return {
    id: row.id,
    host: row.host,
    slug: row.slug,
    name: row.name,
    home_url: row.homeUrl,
    page_urls: row.pageUrls,
    email_from: row.emailFrom,
    email_branding: row.emailBranding,
    locales: row.locales,
    default_locale: row.defaultLocale,
    legal_links: row.legalLinks,
    allowed_redirect_origins: row.allowedRedirectOrigins,
    webhook_url: row.webhookUrl,
    service_scopes: row.serviceScopes,
    has_webhook_secret: row.webhookSecret !== null,
    has_service_key: row.serviceKeyHash !== null,
  };
}

async function writeSite<T>(write: () => Promise<T>) {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolation(error))
      throw new APIError("BAD_REQUEST", { code: ErrorCode.VALIDATION_ERROR, message: "host or slug is already used by another site" });
    throw error;
  }
}

/** A client in the plugin's RFC 7591 shape. */
type OAuthClientResponse = object;

/** The OAuth provider plugin's client endpoints, called in this process with the admin's own headers. */
export interface OAuthClientCalls {
  create: (body: Record<string, unknown>, headers: Headers) => Promise<OAuthClientResponse>;
  update: (body: { client_id: string; update: Record<string, unknown> }, headers: Headers) => Promise<OAuthClientResponse>;
  delete: (body: { client_id: string }, headers: Headers) => Promise<unknown>;
  rotateSecret: (body: { client_id: string }, headers: Headers) => Promise<OAuthClientResponse>;
}

const clientInput = z.strictObject({ client_id: text(256).min(1) });
// The plugin checks the other client fields. The access fields are ours, and the plugin never accepts them.
const createClientInput = z.looseObject({
  internal: z.boolean().optional(),
  open_to_all: z.boolean().optional(),
  allowed_group_ids: z.array(text(128).min(1)).max(50).optional(),
});
const updateClientInput = z.strictObject({ client_id: text(256).min(1), update: createClientInput });

interface ClientAccess {
  internal?: boolean;
  openToAll?: boolean;
  groupIds?: string[];
}

const refused = (message: string, code: ErrorCode = ErrorCode.VALIDATION_ERROR) => new APIError("BAD_REQUEST", { code, message });

/** Refuses unknown groups and contradicting access settings, before anything is written. */
async function checkAccess(db: Db, change: ClientAccess, clientId?: string) {
  const [current] = clientId ? await db.select().from(oauthClient).where(eq(oauthClient.clientId, clientId)) : [];
  // The plugin answers for an unknown client.
  if (clientId && !current) return;
  if (change.groupIds?.length && (await db.$count(group, inArray(group.id, change.groupIds))) !== new Set(change.groupIds).size) {
    throw refused("Group not found", ErrorCode.GROUP_NOT_FOUND);
  }
  if (!(change.openToAll ?? current?.openToAll)) return;
  if (change.internal ?? current?.internal) throw refused("An internal client cannot be open to every account");
  const groups = change.groupIds?.length ?? (clientId ? await db.$count(oauthClientGroup, eq(oauthClientGroup.clientId, clientId)) : 0);
  if (groups) throw refused("A client open to every account has no allowed groups");
}

async function setAccess(db: Db, clientId: string, { internal, openToAll, groupIds }: ClientAccess) {
  if (internal === undefined && openToAll === undefined && !groupIds) return;
  await db.transaction(async (tx) => {
    if (internal !== undefined || openToAll !== undefined) {
      await tx.update(oauthClient).set({ internal, openToAll }).where(eq(oauthClient.clientId, clientId));
    }
    if (groupIds) {
      await tx.delete(oauthClientGroup).where(eq(oauthClientGroup.clientId, clientId));
      const unique = [...new Set(groupIds)];
      if (unique.length) await tx.insert(oauthClientGroup).values(unique.map((groupId) => ({ clientId, groupId })));
    }
    await revokeDisallowedTokens(tx, { clientId });
  });
}

function toAdminClient(row: typeof oauthClient.$inferSelect, allowedGroupIds: string[]): AdminOAuthClient {
  return {
    client_id: row.clientId,
    client_name: row.name,
    client_uri: row.uri,
    logo_uri: row.icon,
    redirect_uris: row.redirectUris,
    post_logout_redirect_uris: row.postLogoutRedirectUris ?? [],
    scope: row.scopes?.join(" ") ?? null,
    grant_types: row.grantTypes ?? [],
    response_types: row.responseTypes ?? [],
    token_endpoint_auth_method: row.tokenEndpointAuthMethod,
    application_type: row.applicationType,
    skip_consent: row.skipConsent ?? false,
    require_pkce: row.requirePKCE ?? false,
    enable_end_session: row.enableEndSession ?? false,
    disabled: row.disabled ?? false,
    internal: row.internal,
    open_to_all: row.openToAll,
    allowed_group_ids: allowedGroupIds,
    created_at: row.createdAt?.toISOString() ?? null,
  };
}

const changeEmailInput = z.strictObject({ user_id: text(128).min(1), email: z.email().trim().toLowerCase().max(320) });
const emailTaken = () => new APIError("UNPROCESSABLE_ENTITY", { code: ErrorCode.USER_ALREADY_EXISTS, message: "Another account uses this email" });

const siteInput = z.strictObject({ id: text(128).min(1) });

/** The admin API for the dashboard on the central host. Every change is logged with the acting admin. */
export function adminApi(db: Db, centralUrl: URL, optionalTwoFactor: boolean, clients: OAuthClientCalls, pictures?: PictureService) {
  return {
    id: "osthelia-admin",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path?.startsWith("/admin/") ?? false,
          handler: createAuthMiddleware((ctx) => requireStrongAdmin(db, centralUrl, optionalTwoFactor, ctx)),
        },
      ],
    },
    endpoints: {
      adminSearchUsers: createAuthEndpoint(
        "/admin/users",
        {
          method: "GET",
          query: z.object({ query: text(320).optional(), limit: z.coerce.number().int().min(1).max(100).default(20) }),
          use: [sensitiveSessionMiddleware],
        },
        async (ctx) => {
          ctx.setHeader("cache-control", "private, no-store");
          return ctx.json(await searchUsers(db, ctx.query.query || undefined, ctx.query.limit));
        },
      ),
      adminUserDetail: createAuthEndpoint(
        "/admin/users/detail",
        { method: "GET", query: z.object({ user_id: text(128).min(1) }), use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          ctx.setHeader("cache-control", "private, no-store");
          return ctx.json(await readUserDetail(db, ctx.query.user_id));
        },
      ),
      adminResetTwoFactor: createAuthEndpoint(
        "/admin/users/reset-two-factor",
        { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const { user_id: id } = parse(userInput, ctx.body);
          // The user's sessions end with the factor: none of them may count as signed in with 2FA again once a
          // new factor is set up, and whoever had the old one is signed out.
          const revoked = await db.transaction(async (tx) => {
            await lockUser(tx, id);
            await tx.delete(twoFactor).where(eq(twoFactor.userId, id));
            await tx.update(user).set({ twoFactorEnabled: false, updatedAt: new Date() }).where(eq(user.id, id));
            await recordActivity(tx, ctx, "admin.user.two_factor_reset", id, ctx.context.session.user.id);
            return revokeSessions(tx, id);
          });
          if (revoked.some((row) => row.id === ctx.context.session.session.id)) deleteSessionCookie(ctx);
          return ctx.json({ success: true });
        },
      ),
      adminRevokeSessions: createAuthEndpoint(
        "/admin/users/revoke-sessions",
        { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const { user_id: id } = parse(userInput, ctx.body);
          const revoked = await db.transaction(async (tx) => {
            await lockUser(tx, id);
            await recordActivity(tx, ctx, "admin.user.sessions_revoked", id, ctx.context.session.user.id);
            return revokeSessions(tx, id);
          });
          if (revoked.some((row) => row.id === ctx.context.session.session.id)) deleteSessionCookie(ctx);
          return ctx.json({ success: true });
        },
      ),
      // For pictures the moderation let through.
      adminRemovePicture: createAuthEndpoint(
        "/admin/users/remove-picture",
        { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const { user_id: id } = parse(userInput, ctx.body);
          const picture = await db.transaction(async (tx) => {
            await lockUser(tx, id);
            const [current] = await tx.select({ image: user.image }).from(user).where(eq(user.id, id));
            await tx.update(user).set({ image: null, imageAccountId: null, updatedAt: new Date() }).where(eq(user.id, id));
            await queueProfileUpdate(tx, id);
            await recordActivity(tx, ctx, "admin.user.picture_removed", id, ctx.context.session.user.id);
            return current?.image;
          });
          await pictures?.remove(picture);
          return ctx.json({ success: true });
        },
      ),
      adminDeleteUser: createAuthEndpoint("/admin/users/delete", { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const { user_id: id } = parse(userInput, ctx.body);
        const picture = await db.transaction(async (tx) => {
          await lockUser(tx, id);
          // The entry's user_id is cleared with the account, so the deleted ID is kept in the metadata.
          await recordActivity(tx, ctx, "admin.user.deleted", id, ctx.context.session.user.id, { user_id: id });
          return deleteUser(tx, id);
        });
        await pictures?.remove(picture);
        if (id === ctx.context.session.user.id) deleteSessionCookie(ctx);
        return ctx.json({ success: true });
      }),
      adminChangeEmail: createAuthEndpoint(
        "/admin/users/change-email",
        { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const { user_id: id, email } = parse(changeEmailInput, ctx.body);
          let revoked: { id: string }[];
          try {
            revoked = await db.transaction(async (tx) => {
              await lockUser(tx, id);
              const [other] = await tx
                .select({ id: user.id })
                .from(user)
                .where(and(eq(user.email, email), ne(user.id, id)));
              if (other) throw emailTaken();
              await tx.update(user).set({ email, emailVerified: false, updatedAt: new Date() }).where(eq(user.id, id));
              await queueProfileUpdate(tx, id);
              await recordActivity(tx, ctx, "admin.user.email_changed", id, ctx.context.session.user.id);
              await revokeResetLinks(tx, id);
              return revokeSessions(tx, id);
            });
          } catch (error) {
            if (isUniqueViolation(error, "user_email_unique")) throw emailTaken();
            throw error;
          }
          // The new address is unverified until its owner confirms it, with the usual email.
          const changed = await ctx.context.internalAdapter.findUserById(id);
          if (changed) await sendVerificationEmailFn(ctx, changed);
          if (revoked.some((row) => row.id === ctx.context.session.session.id)) deleteSessionCookie(ctx);
          return ctx.json({ success: true });
        },
      ),
      adminListClaims: createAuthEndpoint("/admin/organization-claims", { method: "GET", use: [sensitiveSessionMiddleware] }, async (ctx) => {
        ctx.setHeader("cache-control", "private, no-store");
        return ctx.json(await listClaims(db));
      }),
      adminDecideClaim: createAuthEndpoint(
        "/admin/organization-claims/decide",
        { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const { id, approve } = parse(z.strictObject({ id: text(128).min(1), approve: z.boolean() }), ctx.body);
          await db.transaction(async (tx) => {
            const claim = await decideClaim(tx, id, approve, ctx.context.session.user.id);
            if (!approve) return;
            // The site the claim came from, attached first so that it hears about its new owner.
            if (claim.siteId) {
              const link = { organizationId: claim.organizationId, siteId: claim.siteId };
              const [attached] = await tx.insert(organizationSite).values(link).onConflictDoNothing().returning();
              if (attached) await queueSnapshot(tx, "organization.created", claim.organizationId, [claim.siteId]);
            }
            await addFirstOwner(tx, claim.organizationId, claim.userId);
          });
          return ctx.json({ success: true });
        },
      ),
      adminListAdmins: createAuthEndpoint("/admin/admins", { method: "GET", use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const rows = await db
          .select({ user_id: ostheliaAdmin.userId, email: user.email, name: user.name, added_by: ostheliaAdmin.addedBy, added_at: ostheliaAdmin.addedAt })
          .from(ostheliaAdmin)
          .innerJoin(user, eq(user.id, ostheliaAdmin.userId))
          .orderBy(ostheliaAdmin.addedAt, ostheliaAdmin.userId);
        const admins: OstheliaAdmin[] = rows.map((row) => ({ ...row, added_at: row.added_at.toISOString() }));
        ctx.setHeader("cache-control", "private, no-store");
        return ctx.json(admins);
      }),
      adminAddAdmin: createAuthEndpoint("/admin/admins/add", { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const { user_id: id } = parse(userInput, ctx.body);
        const actor = ctx.context.session.user.id;
        await db.transaction(async (tx) => {
          await lockUser(tx, id);
          // Without a factor, whoever has the password could set one up and get the rights.
          if (!optionalTwoFactor && !(await hasEnrolledFactor(tx, id))) {
            throw new APIError("BAD_REQUEST", { code: ErrorCode.ADMIN_TWO_FACTOR_REQUIRED, message: "The user needs 2FA or a passkey to become an admin" });
          }
          const added = await tx.insert(ostheliaAdmin).values({ userId: id, addedBy: actor }).onConflictDoNothing().returning({ id: ostheliaAdmin.userId });
          if (added.length) await recordActivity(tx, ctx, "admin.admin.added", id, actor);
        });
        return ctx.json({ success: true });
      }),
      adminRemoveAdmin: createAuthEndpoint("/admin/admins/remove", { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const { user_id: id } = parse(userInput, ctx.body);
        const actor = ctx.context.session.user.id;
        await db.transaction(async (tx) => {
          const removed = await tx.delete(ostheliaAdmin).where(eq(ostheliaAdmin.userId, id)).returning({ id: ostheliaAdmin.userId });
          if (removed.length) await recordActivity(tx, ctx, "admin.admin.removed", id, actor);
        });
        return ctx.json({ success: true });
      }),
      adminListSites: createAuthEndpoint("/admin/sites", { method: "GET", use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const rows = await db.select().from(site).orderBy(site.slug);
        ctx.setHeader("cache-control", "private, no-store");
        return ctx.json(rows.map(toAdminSite));
      }),
      adminCreateSite: createAuthEndpoint("/admin/sites/create", { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const input = parse(createSiteInput, ctx.body);
        const created = await writeSite(() =>
          db.transaction(async (tx) => {
            const [row] = await tx
              .insert(site)
              .values(siteColumns(input) as typeof site.$inferInsert)
              .returning();
            await recordActivity(tx, ctx, "admin.site.created", null, ctx.context.session.user.id, { site_id: row!.id });
            return row!;
          }),
        );
        ctx.setStatus(201);
        return ctx.json(toAdminSite(created));
      }),
      adminUpdateSite: createAuthEndpoint("/admin/sites/update", { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const { id, update } = parse(updateSiteInput, ctx.body);
        const updated = await writeSite(() =>
          db.transaction(async (tx) => {
            const [current] = await tx.select({ slug: site.slug }).from(site).where(eq(site.id, id)).for("update");
            if (!current) throw notFound();
            // The central site is found by its slug, so that slug can't move to another site or away from this one.
            if (update.slug !== undefined && (update.slug === centralSiteSlug) !== (current.slug === centralSiteSlug)) {
              throw new APIError("BAD_REQUEST", { code: ErrorCode.VALIDATION_ERROR, message: "The slug of the central site can't be changed" });
            }
            const [row] = await tx.update(site).set(siteColumns(update)).where(eq(site.id, id)).returning();
            if (!row) throw notFound();
            await recordActivity(tx, ctx, "admin.site.updated", null, ctx.context.session.user.id, { site_id: id, fields: Object.keys(update) });
            return row;
          }),
        );
        return ctx.json(toAdminSite(updated));
      }),
      adminRotateServiceKey: createAuthEndpoint(
        "/admin/sites/rotate-service-key",
        { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const { id } = parse(siteInput, ctx.body);
          // Only the hash is stored; the key is shown this once.
          const key = randomBytes(32).toString("hex");
          await db.transaction(async (tx) => {
            const [row] = await tx
              .update(site)
              .set({ serviceKeyHash: createHash("sha256").update(key).digest("hex") })
              .where(eq(site.id, id))
              .returning({ id: site.id });
            if (!row) throw notFound();
            await recordActivity(tx, ctx, "admin.site.service_key_rotated", null, ctx.context.session.user.id, { site_id: id });
          });
          ctx.setHeader("cache-control", "private, no-store");
          return ctx.json({ service_key: key });
        },
      ),
      adminRotateWebhookSecret: createAuthEndpoint(
        "/admin/sites/rotate-webhook-secret",
        { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const { id } = parse(siteInput, ctx.body);
          // Stored as is: deliveries are signed with it.
          const secret = `${WEBHOOK_SECRET_PREFIX}${randomBytes(32).toString("base64")}`;
          await db.transaction(async (tx) => {
            const [row] = await tx.update(site).set({ webhookSecret: secret }).where(eq(site.id, id)).returning({ id: site.id });
            if (!row) throw notFound();
            await recordActivity(tx, ctx, "admin.site.webhook_secret_rotated", null, ctx.context.session.user.id, { site_id: id });
          });
          ctx.setHeader("cache-control", "private, no-store");
          return ctx.json({ webhook_secret: secret });
        },
      ),
      // The plugin's own hooks log the client changes with the acting admin.
      adminListClients: createAuthEndpoint("/admin/oauth-clients", { method: "GET", use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const rows = await db.select().from(oauthClient).orderBy(oauthClient.createdAt, oauthClient.clientId);
        ctx.setHeader("cache-control", "private, no-store");
        const allowed = await db.select().from(oauthClientGroup).orderBy(oauthClientGroup.groupId);
        return ctx.json(
          rows.map((row) =>
            toAdminClient(
              row,
              allowed.filter((entry) => entry.clientId === row.clientId).map((entry) => entry.groupId),
            ),
          ),
        );
      }),
      adminCreateClient: createAuthEndpoint(
        "/admin/oauth-clients/create",
        { method: "POST", body: z.record(z.string(), z.unknown()), use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const { internal, open_to_all: openToAll, allowed_group_ids: groupIds, ...body } = parse(createClientInput, ctx.body);
          const access = { internal, openToAll, groupIds };
          await checkAccess(db, access);
          const created = (await clients.create(body, ctx.headers!)) as { client_id: string };
          // A client is created closed, so a failure here never leaves it open.
          await setAccess(db, created.client_id, access);
          ctx.setStatus(201);
          ctx.setHeader("cache-control", "private, no-store");
          return ctx.json(created as Record<string, unknown>);
        },
      ),
      adminUpdateClient: createAuthEndpoint(
        "/admin/oauth-clients/update",
        { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const input = parse(updateClientInput, ctx.body);
          // The plugin rejects empty values, so emptied fields are cleared here, once it has accepted the change.
          const { internal, open_to_all: openToAll, allowed_group_ids: groupIds, ...update } = input.update;
          const access = { internal, openToAll, groupIds };
          await checkAccess(db, access, input.client_id);
          const cleared: Partial<typeof oauthClient.$inferInsert> = {};
          if (Array.isArray(update.post_logout_redirect_uris) && update.post_logout_redirect_uris.length === 0) {
            delete update.post_logout_redirect_uris;
            cleared.postLogoutRedirectUris = null;
          }
          if (update.scope === "") {
            delete update.scope;
            cleared.scopes = null;
          }
          const updated = (await clients.update({ client_id: input.client_id, update }, ctx.headers!)) as Record<string, unknown>;
          if (Object.keys(cleared).length) {
            await db.update(oauthClient).set(cleared).where(eq(oauthClient.clientId, input.client_id));
            if ("postLogoutRedirectUris" in cleared) delete updated.post_logout_redirect_uris;
            if ("scopes" in cleared) delete updated.scope;
          }
          await setAccess(db, input.client_id, access);
          return ctx.json(updated);
        },
      ),
      adminDeleteClient: createAuthEndpoint(
        "/admin/oauth-clients/delete",
        { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const input = parse(clientInput, ctx.body);
          await clients.delete(input, ctx.headers!);
          return ctx.json({ success: true });
        },
      ),
      adminRotateClientSecret: createAuthEndpoint(
        "/admin/oauth-clients/rotate-secret",
        { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const input = parse(clientInput, ctx.body);
          const rotated = await clients.rotateSecret(input, ctx.headers!);
          ctx.setHeader("cache-control", "private, no-store");
          return ctx.json(rotated as Record<string, unknown>);
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
