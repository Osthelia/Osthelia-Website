import { APIError, createAuthMiddleware } from "better-auth/api";
import { deleteSessionCookie, expireCookie } from "better-auth/cookies";
import { constantTimeEqual, generateRandomString, makeSignature } from "better-auth/crypto";

/** Added to the hash of the login page's URL, so it asks for the code right away. */
export const twoFactorHashFlag = "two-factor";

// The two-factor plugin's cookie names and lifetime, so that its verify routes take over from here.
const challengeCookie = "two_factor";
const trustCookie = "trust_device";
const challengeMaxAge = 10 * 60;

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

async function isTrustedDevice(ctx: HookContext, userId: string) {
  const cookie = ctx.context.createAuthCookie(trustCookie);
  const [token, identifier] = ((await ctx.getSignedCookie(cookie.name, ctx.context.secret)) || "").split("!");
  if (!token || !identifier) return false;
  // Signed as the plugin signs it: HMAC-SHA256, base64url without padding.
  const signed = await makeSignature(`${userId}!${identifier}`, ctx.context.secret);
  const expected = Buffer.from(signed, "base64").toString("base64url");
  if (!constantTimeEqual(token, expected)) return false;
  const record = await ctx.context.internalAdapter.findVerificationValue(identifier);
  return record?.value === userId && record.expiresAt > new Date();
}

/**
 * The two-factor plugin only challenges password sign-ins. This does the same for social sign-ins: the new session is
 * dropped and the browser is sent to the login page for the code. It has to run before every plugin hook, so that an
 * OAuth authorization never resumes on the dropped session.
 */
export const socialTwoFactor = (loginPage: (baseURL: string) => URL) =>
  createAuthMiddleware(async (ctx) => {
    if (ctx.path !== "/callback/:id") return;
    const created = ctx.context.newSession;
    if (!created) return;
    const account = (await ctx.context.internalAdapter.findUserById(created.user.id)) as { twoFactorEnabled?: boolean | null } | null;
    if (!account?.twoFactorEnabled || (await isTrustedDevice(ctx, created.user.id))) return;

    deleteSessionCookie(ctx, true);
    await ctx.context.internalAdapter.deleteSession(created.session.token);
    ctx.context.setNewSession(null);
    expireCookie(ctx, ctx.context.createAuthCookie(trustCookie));

    const identifier = `2fa-${generateRandomString(20)}`;
    const expiresAt = new Date(Date.now() + challengeMaxAge * 1000);
    const stored =
      (await ctx.context.internalAdapter.createVerificationValue({ value: created.user.id, identifier, expiresAt })) &&
      (await ctx.context.internalAdapter.createVerificationValue({ value: "0", identifier: `2fa-attempts-${identifier}`, expiresAt }));
    if (!stored) throw new APIError("INTERNAL_SERVER_ERROR", { message: "Could not start two-factor verification" });
    const cookie = ctx.context.createAuthCookie(challengeCookie, { maxAge: challengeMaxAge });
    await ctx.setSignedCookie(cookie.name, identifier, ctx.context.secret, cookie.attributes);

    // The callback URL is kept when it already is the login page, as it may carry an authorization request.
    const login = loginPage(ctx.context.baseURL);
    const returned = ctx.context.returned as { headers?: ConstructorParameters<typeof Headers>[0] } | undefined;
    const location = new Headers(returned?.headers).get("location") ?? ctx.context.responseHeaders?.get("location");
    const wanted = location ? new URL(location, login) : null;
    const target = wanted?.origin === login.origin && wanted.pathname === login.pathname ? wanted : login;
    target.hash = target.hash ? `${target.hash.slice(1)}&${twoFactorHashFlag}` : twoFactorHashFlag;
    throw ctx.redirect(target.href);
  });
