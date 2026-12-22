import { createAuthMiddleware } from "better-auth/api";
import { deleteSessionCookie } from "better-auth/cookies";

/** The confirmation link signs the user in, but never past 2FA. */
export const noSignInPastTwoFactor = createAuthMiddleware(async (ctx) => {
  if (ctx.path !== "/verify-email") return;
  const created = ctx.context.newSession;
  if (!created) return;
  // Read again: a never-verified account loses its 2FA during the verification, after the user was loaded.
  const stored = (await ctx.context.internalAdapter.findUserById(created.user.id)) as { twoFactorEnabled?: boolean | null } | null;
  if (!stored?.twoFactorEnabled) return;

  // A session the request already had (signed in with 2FA) stays.
  const current = await ctx.getSignedCookie(ctx.context.authCookies.sessionToken.name, ctx.context.secret);
  if (current === created.session.token) return;

  deleteSessionCookie(ctx, true);
  await ctx.context.internalAdapter.deleteSession(created.session.token);
  ctx.context.setNewSession(null);
});
