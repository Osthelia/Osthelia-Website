import { randomUUID } from "node:crypto";
import { type AccountSession, ErrorCode, type PictureChoice, type Profile, type SocialProvider } from "@osthelia/id-contract";
import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  freshSessionMiddleware,
  getAuthoritativeSessionFromCtx,
  sensitiveSessionMiddleware,
} from "better-auth/api";
import { BASE_ERROR_CODES } from "better-auth";
import { deleteSessionCookie } from "better-auth/cookies";
import { and, eq, gt, inArray, like, or, sql } from "drizzle-orm";
import * as z from "zod";
import { revokeOAuthTokens } from "../auth/oauth-tokens.ts";
import { claimTotpCode } from "../auth/two-factor.ts";
import { usernameProblem, usernameProblems, usernameTaken } from "../auth/username.ts";
import { type Db, isUniqueViolation, type Transaction } from "../db/index.ts";
import { account, accountActivity, oauthConsent, passkey, rateLimit, session, site, user, userSite, userSocial, verification } from "../db/schema/index.ts";
import { leaveOrganizations } from "../organizations/hooks.ts";
import { queueUserEvent } from "../webhooks/queue.ts";
import { maxPictureBytes, type PictureService, picturesUnavailable } from "./pictures.ts";
import { readProfiles, socialProviderIds } from "./profiles.ts";

// TODO: Share text validation across schemas using drizzle-zod.
export const text = (maximum: number) =>
  z
    .string()
    .trim()
    .max(maximum)
    .refine((value) => !value.includes("\0"));
const name = text(255).min(1);
const updateInput = z
  .strictObject({
    name: name.optional(),
    username: z.string().trim().optional(),
    pronouns: text(64).nullable().optional(),
    bio: text(2000).nullable().optional(),
    socials: z
      .array(z.strictObject({ platform: text(32).min(1), handle: text(256).min(1) }))
      .max(20)
      .optional(),
    picture_account: z
      .strictObject({ provider: z.enum(socialProviderIds), id: text(256).min(1) })
      .nullable()
      .optional(),
  })
  .refine((body) => Object.keys(body).length > 0);

export const badInput = (error: z.ZodError) =>
  new APIError("BAD_REQUEST", {
    code: ErrorCode.VALIDATION_ERROR,
    message: error.issues.map(({ path, message }) => (path.length ? `${path.join(".")}: ${message}` : message)).join("; "),
  });

const pictureInput = z.strictObject({
  image: z
    .base64()
    .min(1)
    .max(Math.ceil(maxPictureBytes / 3) * 4),
});

const noProfile = () => new APIError("NOT_FOUND", { code: ErrorCode.USER_NOT_FOUND, message: "User not found" });
const noStore = { "cache-control": "private, no-store" };

export const validProfileName = (value: unknown) => name.safeParse(value).success;

/** 5 imports a minute per user: /profile also serves reads and other edits, so a limit on its path would not fit. */
async function limitPictureImports(db: Db, userId: string) {
  const now = Date.now();
  const expired = sql`${rateLimit.lastRequest} <= ${now - 60_000}`;
  const [row] = await db
    .insert(rateLimit)
    .values({ id: randomUUID(), key: `picture-import|${userId}`, count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimit.count} + 1 end`,
        lastRequest: sql`case when ${expired} then ${now} else ${rateLimit.lastRequest} end`,
      },
    })
    .returning({ count: rateLimit.count });
  if (row && row.count > 5) throw new APIError("TOO_MANY_REQUESTS", { code: ErrorCode.RATE_LIMITED, message: "Too many requests" });
}

async function updateProfile(db: Db, id: string, body: z.infer<typeof updateInput>, pictures?: PictureService): Promise<Profile> {
  const { socials, picture_account: picture, username, ...patch } = body;
  const problem = username === undefined ? undefined : usernameProblem(username);
  if (problem) throw new APIError("BAD_REQUEST", { code: problem, message: usernameProblems[problem] });

  // A linked account's picture is copied and moderated like an upload, before anything is saved.
  let imported: string | null = null;
  let created = false;
  if (picture) {
    const [linked] = await db
      .select({ image: account.providerImage })
      .from(account)
      .where(and(eq(account.userId, id), eq(account.providerId, picture.provider), eq(account.accountId, picture.id)));
    if (!linked) throw new APIError("NOT_FOUND", { code: ErrorCode.ACCOUNT_NOT_FOUND, message: "Linked account not found" });
    if (linked.image) {
      if (!pictures) throw picturesUnavailable();
      const [current] = await db.select({ image: user.image }).from(user).where(eq(user.id, id));
      imported = pictures.importedUrl(id, linked.image);
      if (current?.image !== imported) {
        await limitPictureImports(db, id);
        imported = await pictures.importFrom(id, linked.image);
        created = true;
      }
    }
  }

  let replaced: string | null = null;
  try {
    const saved = await db.transaction(async (tx) => {
      // Serialize profile edits, picture refreshes and social-list replacement for this user.
      const [current] = await tx.select({ id: user.id, image: user.image }).from(user).where(eq(user.id, id)).for("update");
      if (!current) throw noProfile();

      // Stored the way the username plugin stores it.
      const changes: Partial<typeof user.$inferInsert> =
        username === undefined ? patch : { ...patch, username: username.toLowerCase(), displayUsername: username };
      if (picture === null) {
        changes.image = null;
        changes.imageAccountId = null;
      } else if (picture) {
        const [linked] = await tx
          .select({ id: account.id })
          .from(account)
          .where(and(eq(account.userId, id), eq(account.providerId, picture.provider), eq(account.accountId, picture.id)));
        if (!linked) throw new APIError("NOT_FOUND", { code: ErrorCode.ACCOUNT_NOT_FOUND, message: "Linked account not found" });
        changes.image = imported;
        changes.imageAccountId = linked.id;
      }
      if (changes.image !== undefined && changes.image !== current.image) replaced = current.image;
      await tx
        .update(user)
        .set({ ...changes, updatedAt: new Date() })
        .where(eq(user.id, id));

      if (socials !== undefined) {
        await tx.delete(userSocial).where(eq(userSocial.userId, id));
        if (socials.length) await tx.insert(userSocial).values(socials.map((social, position) => ({ ...social, userId: id, position })));
      }
      const [profile] = await readProfiles(tx, [id]);
      if (!profile) throw noProfile();
      await queueUserEvent(tx, { type: "user.updated", data: { user: profile } });
      return profile;
    });
    await pictures?.remove(replaced);
    return saved;
  } catch (error) {
    if (created) {
      // Unless a concurrent request made this file the picture.
      const [current] = await db.select({ image: user.image }).from(user).where(eq(user.id, id));
      if (current?.image !== imported) await pictures?.remove(imported);
    }
    if (isUniqueViolation(error, "user_username_lower_idx")) {
      throw usernameTaken();
    }
    throw error;
  }
}

/** Publishes an uploaded picture and makes it the user's, in place of the previous one. */
async function uploadPicture(db: Db, pictures: PictureService, id: string, upload: Buffer): Promise<Profile> {
  const url = await pictures.publish(upload);
  let replaced: string | null = null;
  let profile: Profile;
  try {
    profile = await db.transaction(async (tx) => {
      const [current] = await tx.select({ image: user.image }).from(user).where(eq(user.id, id)).for("update");
      if (!current) throw noProfile();
      replaced = current.image;
      // Without a linked account as its source, a social sign-in never overwrites it.
      await tx.update(user).set({ image: url, imageAccountId: null, updatedAt: new Date() }).where(eq(user.id, id));
      const [updated] = await readProfiles(tx, [id]);
      if (!updated) throw noProfile();
      await queueUserEvent(tx, { type: "user.updated", data: { user: updated } });
      return updated;
    });
  } catch (error) {
    await pictures.remove(url);
    throw error;
  }
  await pictures.remove(replaced);
  return profile;
}

async function listSessions(db: Pick<Db, "select">, userId: string) {
  const rows = await db
    .select({
      id: session.id,
      expiresAt: session.expiresAt,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
      authMethod: session.authMethod,
    })
    .from(session)
    .where(and(eq(session.userId, userId), gt(session.expiresAt, new Date())))
    .orderBy(session.createdAt, session.id);
  return rows.map(
    ({ expiresAt, createdAt, updatedAt, ipAddress, userAgent, authMethod, id }) =>
      ({
        id,
        expires_at: expiresAt.toISOString(),
        created_at: createdAt.toISOString(),
        updated_at: updatedAt.toISOString(),
        ip_address: ipAddress,
        user_agent: userAgent,
        auth_method: authMethod,
      }) satisfies Omit<AccountSession, "current">,
  );
}

async function exportAccount(db: Db, id: string, passkeyRpId: string) {
  return db.transaction(
    async (tx) => {
      const [profile] = await readProfiles(tx, [id]);
      if (!profile) throw noProfile();
      const [identity] = await tx
        .select({
          created_at: user.createdAt,
          updated_at: user.updatedAt,
          two_factor_enabled: user.twoFactorEnabled,
        })
        .from(user)
        .where(eq(user.id, id));
      const sessions = await listSessions(tx, id);
      const accounts = await tx
        .select({
          provider: account.providerId,
          username: account.providerUsername,
          picture: account.providerImage,
          linked_at: account.createdAt,
        })
        .from(account)
        .where(eq(account.userId, id));
      const passkeys = await tx
        .select({
          name: passkey.name,
          created_at: passkey.createdAt,
          device_type: passkey.deviceType,
        })
        .from(passkey)
        .where(eq(passkey.userId, id));
      const sites = await tx
        .select({ site: site.slug, first_seen_at: userSite.firstSeenAt, last_seen_at: userSite.lastSeenAt })
        .from(userSite)
        .innerJoin(site, eq(site.id, userSite.siteId))
        .where(eq(userSite.userId, id));
      const activity = await tx
        .select({ type: accountActivity.type, ip_address: accountActivity.ipAddress, created_at: accountActivity.createdAt })
        .from(accountActivity)
        .where(eq(accountActivity.userId, id));
      const consents = await tx
        .select({ client_id: oauthConsent.clientId, scopes: oauthConsent.scopes, created_at: oauthConsent.createdAt })
        .from(oauthConsent)
        .where(eq(oauthConsent.userId, id));
      return { profile, identity, sessions, accounts, passkeys: passkeys.map((entry) => ({ ...entry, domain: passkeyRpId })), sites, activity, consents };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/** Ends the user's sessions, or only the one with this ID, and tells the user's sites. */
export async function revokeSessions(tx: Transaction, userId: string, id?: string) {
  // Before the delete, which unlinks the tokens from their session.
  if (id !== undefined) await revokeOAuthTokens(tx, { sessionId: id });
  const rows = await tx
    .delete(session)
    .where(and(eq(session.userId, userId), id === undefined ? undefined : eq(session.id, id)))
    .returning({ id: session.id });
  if (id === undefined) await revokeOAuthTokens(tx, { userId });
  // Signing out everywhere is told even without a session here: a site may still hold an older login.
  if (rows.length || id === undefined) await queueUserEvent(tx, { type: "sessions.revoked", data: { user_id: userId } });
  return rows;
}

/**
 * Deletes the account with its pending verifications and tells the user's sites. Returns the picture, whose file is
 * removed once the transaction is committed.
 */
export async function deleteUser(tx: Transaction, id: string) {
  const [current] = await tx.select({ email: user.email, image: user.image }).from(user).where(eq(user.id, id)).for("update");
  if (!current) throw noProfile();
  await leaveOrganizations(tx, id);
  await queueUserEvent(tx, { type: "user.deleted", data: { user_id: id } });
  await tx
    .delete(verification)
    .where(or(eq(verification.identifier, current.email), and(eq(verification.value, id), like(verification.identifier, "reset-password:%"))));
  await tx.delete(user).where(eq(user.id, id));
  return current.image;
}

type CurrentSession = { user: { id: string }; session: { createdAt: Date } };

const reauthentication = z.strictObject({ password: z.string().min(1).max(1024).optional(), code: z.string().min(1).max(64).optional() });
const newPasswordInput = z.strictObject({ newPassword: z.string(), code: z.string().min(1).max(64).optional() });
/** How recently an account without a password or 2FA must have signed in to export or delete it. */
export const recentSignInMs = 10 * 60 * 1000;

/** Built-in routes that add a way into the account, so they are confirmed like export and deletion. */
const confirmedPaths = new Set(["/change-email", "/link-social"]);

// A passkey is a way into the account too. Its routes take no password, so it is confirmed just before.
const passkeyPaths = new Set(["/passkey/generate-register-options", "/passkey/verify-registration"]);
const confirmationMs = 5 * 60 * 1000;
const confirmationOf = (sessionId: string) => `confirmed-${sessionId}`;

/** The password hash and 2FA state, which decide how the user can confirm an action. */
async function confirmationMethods(db: Db, userId: string) {
  const [credential] = await db
    .select({ hash: account.password })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential")));
  const [found] = await db.select({ enabled: user.twoFactorEnabled }).from(user).where(eq(user.id, userId));
  return { hash: credential?.hash ?? undefined, twoFactorEnabled: found?.enabled === true };
}

/** For accounts with neither a password nor 2FA. */
function requireRecentSignIn(own: CurrentSession["session"]) {
  if (Date.now() - new Date(own.createdAt).getTime() >= recentSignInMs) {
    throw new APIError("FORBIDDEN", { code: ErrorCode.SESSION_NOT_FRESH, message: "Sign in again to continue" });
  }
}

const confirmationRequired = () =>
  new APIError("FORBIDDEN", { code: ErrorCode.REAUTHENTICATION_REQUIRED, message: "Confirm with your password or a two-factor code" });

/**
 * These actions need more than a session, which script on any site page could use. Accounts with a password
 * or 2FA confirm with the password or a current authenticator code; the others must have signed in very recently.
 */
async function reauthenticate(
  db: Db,
  ctx: Pick<GenericEndpointContext, "context">,
  { user: current, session: own }: CurrentSession,
  { password, code }: z.infer<typeof reauthentication>,
) {
  const { hash, twoFactorEnabled } = await confirmationMethods(db, current.id);
  if (!hash && !twoFactorEnabled) return requireRecentSignIn(own);
  if (password === undefined && code === undefined) throw confirmationRequired();
  if (password !== undefined && !(hash && (await ctx.context.password.verify({ hash, password })))) {
    throw new APIError("BAD_REQUEST", { code: ErrorCode.INVALID_PASSWORD, message: "Invalid password" });
  }
  if (code !== undefined && !(twoFactorEnabled && (await claimTotpCode(db, ctx, current.id, code)) === "claimed")) {
    throw new APIError("UNAUTHORIZED", { code: ErrorCode.INVALID_CODE, message: "Invalid code" });
  }
}

export function accountApi(db: Db, passkeyRpId: string, pictureStore?: PictureService) {
  return {
    id: "osthelia-account",
    // Each request can try a password or code.
    rateLimit: [
      { pathMatcher: (path) => ["/account/export", "/account/delete", "/account/confirm", "/set-password"].includes(path), window: 10, max: 3 },
      // Each upload is moderated and stored.
      { pathMatcher: (path) => path === "/profile/picture", window: 60, max: 5 },
    ],
    hooks: {
      before: [
        {
          matcher: (ctx) => confirmedPaths.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const current = await getAuthoritativeSessionFromCtx(ctx);
            // Without a session the route refuses on its own.
            if (!current) return;
            const input = reauthentication.safeParse({ password: ctx.body?.password, code: ctx.body?.code });
            if (!input.success) throw badInput(input.error);
            await reauthenticate(db, ctx, current, input.data);
          }),
        },
        {
          matcher: (ctx) => passkeyPaths.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const current = await getAuthoritativeSessionFromCtx(ctx);
            if (!current) return;
            const { hash, twoFactorEnabled } = await confirmationMethods(db, current.user.id);
            if (!hash && !twoFactorEnabled) return requireRecentSignIn(current.session);
            const confirmed = await ctx.context.internalAdapter.findVerificationValue(confirmationOf(current.session.id));
            if (!confirmed || confirmed.expiresAt <= new Date()) throw confirmationRequired();
          }),
        },
      ],
    },
    endpoints: {
      readProfile: createAuthEndpoint("/profile", { method: "GET", use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const [profile] = await readProfiles(db, [ctx.context.session.user.id]);
        if (!profile) throw noProfile();
        return ctx.json(profile, { headers: noStore });
      }),
      updateProfile: createAuthEndpoint("/profile", { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const input = updateInput.safeParse(ctx.body);
        if (!input.success) throw badInput(input.error);
        return ctx.json(await updateProfile(db, ctx.context.session.user.id, input.data, pictureStore), { headers: noStore });
      }),
      uploadProfilePicture: createAuthEndpoint("/profile/picture", { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const input = pictureInput.safeParse(ctx.body);
        if (!input.success) throw badInput(input.error);
        if (!pictureStore) throw picturesUnavailable();
        const upload = Buffer.from(input.data.image, "base64");
        return ctx.json(await uploadPicture(db, pictureStore, ctx.context.session.user.id, upload), { headers: noStore });
      }),
      listAccountPictures: createAuthEndpoint("/account/pictures", { method: "GET", use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const id = ctx.context.session.user.id;
        const choices = await db
          .select({
            provider: account.providerId,
            id: account.accountId,
            username: account.providerUsername,
            picture: account.providerImage,
            key: account.id,
            selected: user.imageAccountId,
          })
          .from(account)
          .innerJoin(user, eq(user.id, account.userId))
          .where(and(eq(account.userId, id), inArray(account.providerId, socialProviderIds)))
          .orderBy(account.providerId, account.accountId);
        const pictures: PictureChoice[] = choices.map(({ provider, key, selected, ...choice }) => ({
          ...choice,
          provider: provider as SocialProvider,
          current: key === selected,
        }));
        return ctx.json(pictures, { headers: noStore });
      }),
      listAccountSessions: createAuthEndpoint("/account/sessions", { method: "GET", use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const sessions = await listSessions(db, ctx.context.session.user.id);
        return ctx.json(
          sessions.map((session) => ({ ...session, current: session.id === ctx.context.session.session.id })),
          { headers: noStore },
        );
      }),
      revokeAccountSessions: createAuthEndpoint(
        "/account/sessions/revoke",
        { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const input = z.union([z.strictObject({ id: text(128).min(1) }), z.strictObject({ all: z.literal(true) })]).safeParse(ctx.body);
          if (!input.success) throw badInput(input.error);
          const userId = ctx.context.session.user.id;
          const id = "id" in input.data ? input.data.id : undefined;
          const revoked = await db.transaction((tx) => revokeSessions(tx, userId, id));
          if (revoked.some((row) => row.id === ctx.context.session.session.id)) deleteSessionCookie(ctx);
          return ctx.json({ success: true });
        },
      ),
      // Better Auth only offers this to the server. Accounts that have no password confirm with a code or a recent sign-in.
      setAccountPassword: createAuthEndpoint("/set-password", { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const input = newPasswordInput.safeParse(ctx.body);
        if (!input.success) throw badInput(input.error);
        const { newPassword, code } = input.data;
        const { minPasswordLength, maxPasswordLength } = ctx.context.password.config;
        if (newPassword.length < minPasswordLength) throw APIError.from("BAD_REQUEST", BASE_ERROR_CODES.PASSWORD_TOO_SHORT);
        if (newPassword.length > maxPasswordLength) throw APIError.from("BAD_REQUEST", BASE_ERROR_CODES.PASSWORD_TOO_LONG);
        const userId = ctx.context.session.user.id;
        const credential = await ctx.context.internalAdapter.findCredentialAccount(userId);
        if (credential?.password) throw APIError.from("BAD_REQUEST", BASE_ERROR_CODES.PASSWORD_ALREADY_SET);
        await reauthenticate(db, ctx, ctx.context.session, { code });
        const hash = await ctx.context.password.hash(newPassword);
        if (credential) await ctx.context.internalAdapter.updateAccount(credential.id, { password: hash });
        else await ctx.context.internalAdapter.linkAccount({ userId, providerId: "credential", accountId: userId, password: hash });
        return ctx.json({ status: true });
      }),
      /** Allows adding a passkey with this session for a few minutes. */
      confirmAccount: createAuthEndpoint("/account/confirm", { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const input = reauthentication.safeParse(ctx.body ?? {});
        if (!input.success) throw badInput(input.error);
        const current = ctx.context.session;
        await reauthenticate(db, ctx, current, input.data);
        await ctx.context.internalAdapter.createVerificationValue({
          identifier: confirmationOf(current.session.id),
          value: current.user.id,
          expiresAt: new Date(Date.now() + confirmationMs),
        });
        return ctx.json({ success: true });
      }),
      // GET is enough for accounts without a password or 2FA; the others send their password or code with POST.
      exportAccount: createAuthEndpoint("/account/export", { method: ["GET", "POST"], body: z.unknown(), use: [freshSessionMiddleware] }, async (ctx) => {
        const input = reauthentication.safeParse(ctx.body ?? {});
        if (!input.success) throw badInput(input.error);
        await reauthenticate(db, ctx, ctx.context.session, input.data);
        ctx.setHeader("cache-control", noStore["cache-control"]);
        ctx.setHeader("content-disposition", 'attachment; filename="osthelia-account.json"');
        return ctx.json(await exportAccount(db, ctx.context.session.user.id, passkeyRpId));
      }),
      deleteAccount: createAuthEndpoint("/account/delete", { method: "POST", body: z.unknown(), use: [freshSessionMiddleware] }, async (ctx) => {
        const input = reauthentication.extend({ confirm: z.literal(true) }).safeParse(ctx.body);
        if (!input.success) throw badInput(input.error);
        await reauthenticate(db, ctx, ctx.context.session, input.data);
        const id = ctx.context.session.user.id;
        const picture = await db.transaction((tx) => deleteUser(tx, id));
        await pictureStore?.remove(picture);
        deleteSessionCookie(ctx);
        return ctx.json({ success: true });
      }),
    },
  } satisfies BetterAuthPlugin;
}
