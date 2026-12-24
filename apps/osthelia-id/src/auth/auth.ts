import type { PasskeyOptions } from "@better-auth/passkey";
import { ErrorCode } from "@osthelia/id-contract";
import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { customSession } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import * as schema from "../db/schema/index.ts";
import type { LegalLinks } from "../legal-links.ts";
import type { SendEmail } from "../email/send.ts";
import { createSiteEmails } from "../email/site-emails.ts";
import { isLoopbackHost, requestHost } from "../host.ts";
import { withoutQueryValues } from "../log.ts";
import { organizationAccountApi } from "../organizations/account.ts";
import { accountApi, validProfileName } from "../profile/account-api.ts";
import type { PictureService } from "../profile/pictures.ts";
import { readProfiles } from "../profile/profiles.ts";
import { organizationHooks } from "../organizations/hooks.ts";
import { queueUserEvent } from "../webhooks/queue.ts";
import { adminApi, requireFreshAdminSession } from "../admin/admin-api.ts";
import { accountActivityPlugin, recordActivity } from "./activity.ts";
import { clientAccessClaims, clientAccessGuard } from "./client-access.ts";
import { emailChangeFollowUp, emailChangeOf } from "./email-change.ts";
import { schemaOptions } from "./options.ts";
import { groupsApi, groupsClaim } from "./groups.ts";
import { createPasswordVerify } from "./password.ts";
import { sessionSiteOf } from "./session-site.ts";
import { signInLockout } from "./sign-in-lockout.ts";
import { type SocialCredentials, socialAuth } from "./social.ts";
import { socialTwoFactor } from "./social-two-factor.ts";
import { revokeOAuthTokens } from "./oauth-tokens.ts";
import { authMethodFor, hasStrongAuth, twoFactorGuards } from "./two-factor.ts";
import { clearNeverVerifiedAccount, isRegistrant, unverifiedEmailGuards } from "./unverified-email.ts";
import { usernameHooks } from "./username.ts";
import { noSignInPastTwoFactor } from "./verification.ts";

const siteColumns = {
  id: schema.site.id,
  host: schema.site.host,
  slug: schema.site.slug,
  name: schema.site.name,
  homeUrl: schema.site.homeUrl,
  pageUrls: schema.site.pageUrls,
  emailFrom: schema.site.emailFrom,
  emailBranding: schema.site.emailBranding,
  locales: schema.site.locales,
  defaultLocale: schema.site.defaultLocale,
  allowedRedirectOrigins: schema.site.allowedRedirectOrigins,
};

export type Site = { [Key in keyof typeof siteColumns]: (typeof schema.site.$inferSelect)[Key] };

export interface AuthConfig {
  db: Db;
  /** Every site, read from the `site` table at startup. */
  sites: Site[];
  /** The central host, for example `https://osthelia.org`. Every host is served with its protocol. */
  centralUrl: URL;
  /** The passkey domain (WebAuthn RP ID), such as `osthelia.org`: the central host or a parent of it. */
  passkeyRpId: string;
  /** Local development only: admins need no 2FA or passkey. */
  optionalAdminTwoFactor?: boolean;
  secret: string;
  /** Bearer token the Kubernetes CronJobs send to `/internal/cron`. Without it that route refuses every call. */
  cronSecret?: string;
  /** Proxies (IP addresses or CIDR ranges) whose forwarded headers are trusted. */
  trustedProxies: string[];
  socialProviders?: SocialCredentials;
  sendEmail: SendEmail;
  /** Profile picture uploads. Refused without it. */
  pictures?: PictureService;
  /** Links to the Osthelia site's terms and privacy policy, shown on the login pages. Without them, no links are shown. */
  legalLinks?: LegalLinks;
  /** Until when sites may exchange their old login cookies for sessions (`/internal/session-upgrade`). Off without it. */
  sessionUpgradeUntil?: Date;
}

export const loadSites = (db: Db): Promise<Site[]> => db.select(siteColumns).from(schema.site);

export const allowedHosts = ({ sites, centralUrl }: Pick<AuthConfig, "sites" | "centralUrl">) => [...sites.map((site) => site.host), centralUrl.host];

export const protocolOf = (centralUrl: URL): "http" | "https" => (centralUrl.protocol === "http:" ? "http" : "https");

/** Throws when admin 2FA is made optional anywhere but on a development machine. */
export function checkOptionalAdminTwoFactor({ optionalAdminTwoFactor, centralUrl }: Pick<AuthConfig, "optionalAdminTwoFactor" | "centralUrl">) {
  if (!optionalAdminTwoFactor) return;
  if (process.env.NODE_ENV === "production" || !isLoopbackHost(centralUrl.hostname)) {
    throw new Error("Admin 2FA can only be optional in local development");
  }
}

/** Throws unless the passkey domain is the central host or a parent of it, where passkeys always work. */
export function checkPasskeyRpId({ passkeyRpId, centralUrl }: Pick<AuthConfig, "passkeyRpId" | "centralUrl">) {
  const host = centralUrl.hostname;
  if (host !== passkeyRpId && !host.endsWith(`.${passkeyRpId}`)) {
    throw new Error(`The passkey domain ${passkeyRpId} must be the central host ${host} or a parent of it`);
  }
}

// One passkey domain for every site. Sites outside it use the passkeys through Related Origin Requests.
const passkeyOptions = (config: AuthConfig): PasskeyOptions => ({
  rpID: config.passkeyRpId,
  rpName: "Osthelia",
  origin: allowedHosts(config).map((host) => `${protocolOf(config.centralUrl)}://${host}`),
});

// Keep the built-in profile route consistent with the account API.
const validateLegacyProfile = createAuthMiddleware(async (ctx) => {
  if (ctx.path !== "/update-user" && ctx.path !== "/sign-up/email") return;
  // Removal goes through /profile, which also deletes the file.
  if (ctx.body?.image !== undefined && (ctx.path === "/update-user" || ctx.body.image !== null)) {
    throw new APIError("BAD_REQUEST", { code: ErrorCode.FIELD_NOT_ALLOWED, message: "Upload the picture through /profile/picture" });
  }
  if (ctx.path === "/update-user" && ctx.body?.name !== undefined && !validProfileName(ctx.body.name)) {
    throw new APIError("BAD_REQUEST", { code: ErrorCode.VALIDATION_ERROR, message: "Name must be between 1 and 255 characters" });
  }
});

// `hooks` takes one before and one after hook, and the social login uses them. Plugin hooks add up, so ours go here.
// Each handler checks its own paths.
const emailPasswordHooks = {
  id: "osthelia-email-password",
  hooks: {
    before: [{ matcher: () => true, handler: validateLegacyProfile }],
    after: [{ matcher: () => true, handler: noSignInPastTwoFactor }],
  },
} satisfies BetterAuthPlugin;

/** Better Auth's limit for the routes that email an address from the request: 3 requests a minute per client. */
export const emailRateLimit = { window: 60, max: 3 };
/** Invitations: an owner may invite a whole team at once. 10 a minute per client. */
export const invitationRateLimit = { window: 60, max: 10 };

const revocationPaths = new Set(["/revoke-session", "/revoke-sessions", "/revoke-other-sessions", "/change-password", "/reset-password"]);
// Of those, the ones that sign the user out everywhere.
const signOutEverywherePaths = new Set(["/revoke-sessions", "/revoke-other-sessions", "/change-password"]);

/** Client and resource management is for Osthelia admins only. */
const isOstheliaAdmin = (db: Db) => async (userId: string | undefined) => {
  if (!userId) return false;
  const [admin] = await db.select({ userId: schema.ostheliaAdmin.userId }).from(schema.ostheliaAdmin).where(eq(schema.ostheliaAdmin.userId, userId));
  return admin !== undefined;
};

export function createAuth(config: AuthConfig) {
  const { db, sites, centralUrl, secret, sendEmail, optionalAdminTwoFactor = false } = config;
  checkOptionalAdminTwoFactor(config);
  checkPasskeyRpId(config);
  const redirectOrigins = new Map(sites.map((site) => [site.host, site.allowedRedirectOrigins]));
  const emails = createSiteEmails({ sites, centralUrl, sendEmail });
  const isAdmin = isOstheliaAdmin(db);
  const sessionSite = sessionSiteOf(sites, centralUrl);
  // The login page on the host of the request.
  const loginPage = (baseURL: string) => {
    const { origin, host } = new URL(baseURL);
    const site = sites.find((candidate) => candidate.host === host);
    const template = host === centralUrl.host ? undefined : site?.pageUrls.login;
    const path = template ? new URL(template.replaceAll("{locale}", encodeURIComponent(site!.defaultLocale))).pathname : "/login";
    return new URL(path, origin);
  };
  const options = schemaOptions(
    passkeyOptions(config),
    {
      issuer: centralUrl.origin,
      privileges: async ({ user, session, action }) => {
        const allowed =
          !!user &&
          session?.siteId === null &&
          (optionalAdminTwoFactor || (await hasStrongAuth(db, user.id, session.authMethod as string | null))) &&
          (await isAdmin(user.id));
        // Like the admin API: reading needs no recent sign-in, every change does.
        if (allowed && action !== "read" && action !== "list") requireFreshAdminSession(session.createdAt);
        return allowed;
      },
      extensions: [clientAccessClaims(db), groupsClaim(db)],
    },
    {
      organizationHooks: organizationHooks(db),
      sendInvitationEmail: ({ email, id, organization: invitedTo }, request) => emails.invitation({ email }, id, invitedTo.name, request),
    },
  );
  const social = socialAuth(db, options, config.socialProviders, config.pictures);
  const queuedRevocations = new WeakMap<object, Promise<void>>();
  const baseURL = {
    allowedHosts: allowedHosts(config),
    protocol: protocolOf(centralUrl),
    // The app checks the host before Better Auth sees it. Direct calls can use the central host.
    fallback: centralUrl.origin,
  };
  // For activity entries written outside an endpoint's hooks, where only the request is known.
  const activityContext = (request?: Request) => ({
    request,
    context: {
      baseURL: request ? `${baseURL.protocol}://${requestHost(request)}` : centralUrl.origin,
      options: { baseURL },
    },
  });

  const auth = betterAuth({
    ...options,
    ...social,
    hooks: { ...social.hooks, after: socialTwoFactor(loginPage) },
    // `/token` hands every session an issuer-signed JWT, and `/list-sessions` shows the raw tokens of all of the user's
    // sessions. Nothing needs either; the account API lists sessions without their tokens.
    disabledPaths: [...social.disabledPaths, "/token", "/list-sessions"],
    plugins: [
      // Before the username plugin, whose checks it prepares the body for.
      usernameHooks(db),
      ...options.plugins,
      customSession(async ({ user, session }) => {
        const [profile] = await readProfiles(db, [user.id]);
        // The raw token stays in the HttpOnly cookie; page scripts have no use for it.
        const { token, ...withoutToken } = session;
        return { session: withoutToken, user: { ...user, ...profile } };
      }, options),
      emailPasswordHooks,
      emailChangeFollowUp(db, emails.emailChanged),
      twoFactorGuards(db),
      unverifiedEmailGuards(),
      signInLockout(db),
      accountActivityPlugin(db),
      adminApi(
        db,
        centralUrl,
        optionalAdminTwoFactor,
        {
          create: (body, headers): Promise<object> => auth.api.adminCreateOAuthClient({ body: body as never, headers }),
          update: (body, headers): Promise<object> => auth.api.adminUpdateOAuthClient({ body: body as never, headers }),
          delete: (body, headers): Promise<unknown> => auth.api.deleteOAuthClient({ body, headers }),
          rotateSecret: (body, headers): Promise<object> => auth.api.rotateClientSecret({ body, headers }),
        },
        config.pictures,
      ),
      accountApi(db, config.passkeyRpId, config.pictures),
      organizationAccountApi(db),
      groupsApi(db),
      clientAccessGuard(db, centralUrl),
    ],
    databaseHooks: {
      ...social.databaseHooks,
      session: {
        delete: {
          before: async (removed, ctx) => {
            if (ctx && revocationPaths.has(ctx.path)) await revokeOAuthTokens(db, { sessionId: removed.id });
          },
          after: async (removed, ctx) => {
            // A password reset tells the sites itself, with or without a session to end.
            if (!ctx || !revocationPaths.has(ctx.path) || ctx.path === "/reset-password" || removed.expiresAt <= new Date()) return;
            // Bulk revocations call this hook once per session, including concurrent deletes.
            const operation = ctx.request ?? ctx;
            let queued = queuedRevocations.get(operation);
            if (!queued) {
              queued = queueUserEvent(db, { type: "sessions.revoked", data: { user_id: removed.userId } });
              queuedRevocations.set(operation, queued);
            }
            await queued;
            // Also the tokens of sessions that had already ended.
            if (signOutEverywherePaths.has(ctx.path)) await revokeOAuthTokens(db, { userId: removed.userId });
          },
        },
        create: {
          before: async (_session, ctx) => {
            // Outside a request (direct calls in this process) the session keeps the site it was given.
            if (!ctx) return;
            const authMethod = authMethodFor(ctx.path);
            // Elsewhere a replaced session (2FA turned on or off) keeps the method it was created with.
            return { data: { ...(authMethod && { authMethod }), siteId: sessionSite(new URL(ctx.context.baseURL).host) } };
          },
        },
      },
    },
    database: drizzleAdapter(db, { provider: "pg", schema, transaction: true }),
    secret,
    baseURL,
    // Database errors carry the values of the failed query. Better Auth's own messages go through this logger.
    logger: {
      log: (level, message, ...args) => {
        const write = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
        write(`${level.toUpperCase()} [Better Auth]: ${String(withoutQueryValues(message))}`, ...args.map(withoutQueryValues));
      },
    },
    // Better Auth trusts every allowed host on its own. Add the redirect origins of the site the request came in on.
    trustedOrigins: (request) => (request ? (redirectOrigins.get(requestHost(request)) ?? []) : []),
    emailAndPassword: {
      enabled: true,
      // Registration never signs in. That lets it answer the same for an email that already has an account,
      // without requiring a verified email to sign in (imported accounts may not have one).
      autoSignIn: false,
      password: { verify: createPasswordVerify(db) },
      onExistingUserSignUp: ({ user }, request) => emails.existingAccount(user, request),
      sendResetPassword: ({ user, token }, request) => emails.resetPassword(user, token, request),
      onPasswordReset: async ({ user }, request) => {
        await revokeOAuthTokens(db, { userId: user.id });
        await recordActivity(db, activityContext(request), "password.changed", user.id, user.id);
        const cleared = await clearNeverVerifiedAccount(db, activityContext(request), user.id, { keepPassword: true, pictures: config.pictures });
        if (!cleared) await queueUserEvent(db, { type: "sessions.revoked", data: { user_id: user.id } });
      },
      revokeSessionsOnPasswordReset: true,
    },
    emailVerification: {
      sendOnSignUp: true,
      expiresIn: 24 * 60 * 60,
      autoSignInAfterVerification: true,
      beforeEmailVerification: async (user, request) => {
        const keepPassword = isRegistrant(request, secret, user.id);
        await clearNeverVerifiedAccount(db, activityContext(request), user.id, { keepPassword, pictures: config.pictures });
      },
      // An email change sends its link through here too, to the new address.
      sendVerificationEmail: ({ user, token }, request) =>
        emailChangeOf(token) ? emails.changeEmail(user, token, request) : emails.verifyEmail(user, token, request),
    },
    // The link goes to the new address, and the address only changes once it is opened.
    user: {
      ...social.user,
      changeEmail: {
        enabled: true,
        // A verified address approves the change before the new one gets its link.
        sendChangeEmailConfirmation: ({ user, newEmail, token }, request) => emails.confirmEmailChange(user, newEmail, token, request),
      },
    },
    // Sessions are stored in the database (the default without secondary storage).
    rateLimit: {
      ...options.rateLimit,
      enabled: true,
      // Registering an address that has an account emails it, and an email change emails the new address: they get
      // the limit Better Auth gives its own routes that email an address from the request (password reset,
      // verification). Invitations email any address too.
      customRules: {
        "/sign-up/email": emailRateLimit,
        "/change-email": emailRateLimit,
        // Each request can try a password or code.
        "/link-social": { window: 10, max: 3 },
        "/organization/invite-member": invitationRateLimit,
      },
    },
    // Errors land on the site's own page (its root, with `error` in the query), not on Better Auth's HTML error page
    // under /o-id. Better Auth does the same in production; this makes every environment behave alike. Unexpected
    // errors are thrown to the app's error handler instead of being printed by Better Auth's router.
    onAPIError: { throw: true, errorURL: "/" },
    advanced: {
      ...options.advanced,
      // Emails are sent after the response, so its timing doesn't tell whether one was sent. Better Auth logs failures.
      backgroundTasks: { handler: () => {} },
      // The app drops forwarded headers from anyone who isn't a trusted proxy, and leaves one X-Forwarded-For
      // address: the client's. So Better Auth needs no proxy list of its own.
      trustedProxyHeaders: true,
      // Better Auth skips its origin and callback URL checks when NODE_ENV is `test`. Always check.
      disableOriginCheck: false,
      // `__Host-` cookies: Secure, `Path=/` and no `Domain`. Better Auth only knows the `__Secure-` prefix and
      // adds it whenever secure cookies are on, so it is turned off here and `Secure` is set by hand.
      useSecureCookies: false,
      cookiePrefix: "__Host-osthelia",
      defaultCookieAttributes: { secure: true },
    },
  });
  return auth;
}

export type Auth = ReturnType<typeof createAuth>;
