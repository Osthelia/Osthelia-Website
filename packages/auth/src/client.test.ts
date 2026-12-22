// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createOstheliaClient, ErrorCode, LOCALE_HEADER, type OstheliaClient } from "./client.ts";
import * as next from "./next.ts";
import * as react from "./react.ts";
import * as server from "./server.ts";

interface Sent {
  method: string;
  url: URL;
  body: unknown;
  headers: Headers;
}

/** Stands in for the server: records what was sent and answers with the given JSON. */
function mockServer(status = 200, body: unknown = {}) {
  const sent: Sent[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      const text = await request.text();
      sent.push({ method: request.method, url: new URL(request.url), body: text ? JSON.parse(text) : undefined, headers: request.headers });
      return Response.json(body, { status });
    }),
  );
  return sent;
}

afterEach(() => vi.unstubAllGlobals());

describe("entry points", () => {
  it("load", () => {
    expect([next, react, server]).toHaveLength(3);
  });

  it("client re-exports the contract's error codes", () => {
    expect(ErrorCode.INVALID_CODE).toBe("INVALID_CODE");
  });
});

describe("createOstheliaClient", () => {
  it("sends requests to /o-id on the page's own origin with the locale", async () => {
    const sent = mockServer(200, { token: "t", user: { id: "u" } });
    const result = await createOstheliaClient({ locale: "zh-TW" }).signIn.email({ email: "a@example.com", password: "pw" });
    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ token: "t" });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.method).toBe("POST");
    expect(sent[0]!.url.origin).toBe("http://localhost:3000");
    expect(sent[0]!.url.pathname).toBe("/o-id/sign-in/email");
    expect(sent[0]!.body).toMatchObject({ email: "a@example.com", password: "pw" });
    expect(sent[0]!.headers.get(LOCALE_HEADER)).toBe("zh-TW");
  });

  it("uses another base path when asked", async () => {
    const sent = mockServer();
    await createOstheliaClient({ locale: "en", basePath: "/auth" }).signOut();
    expect(sent[0]!.url.pathname).toBe("/auth/sign-out");
  });

  it("returns the server's error code instead of throwing", async () => {
    mockServer(401, { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" });
    const result = await createOstheliaClient({ locale: "en" }).signIn.email({ email: "a@example.com", password: "x" });
    expect(result.data).toBeNull();
    expect(result.error).toMatchObject({ code: ErrorCode.INVALID_EMAIL_OR_PASSWORD, status: 401 });
  });

  it("passes the two-factor step through", async () => {
    mockServer(200, { twoFactorRedirect: true });
    const result = await createOstheliaClient({ locale: "en" }).signIn.username({ username: "ada", password: "pw" });
    expect(result.data).toEqual({ twoFactorRedirect: true });
  });

  // Each action: how to call it, and what the server should see.
  const calls: [string, (client: OstheliaClient) => unknown, string, string, unknown?][] = [
    ["sign up", (c) => c.signUp.email({ email: "a@example.com", password: "pw", name: "Ada" }), "POST", "/o-id/sign-up/email", { name: "Ada" }],
    ["sign in with username", (c) => c.signIn.username({ username: "ada", password: "pw" }), "POST", "/o-id/sign-in/username", { username: "ada" }],
    [
      "sign in with Discord",
      (c) => c.signIn.social({ provider: "discord", callbackURL: "/dashboard" }),
      "POST",
      "/o-id/sign-in/social",
      { provider: "discord" },
    ],
    ["sign out", (c) => c.signOut(), "POST", "/o-id/sign-out"],
    ["get session", (c) => c.getSession(), "GET", "/o-id/get-session"],
    ["username check", (c) => c.isUsernameAvailable({ username: "ada" }), "POST", "/o-id/is-username-available", { username: "ada" }],
    ["verification email", (c) => c.sendVerificationEmail({ email: "a@example.com" }), "POST", "/o-id/send-verification-email", { email: "a@example.com" }],
    ["password reset request", (c) => c.requestPasswordReset({ email: "a@example.com" }), "POST", "/o-id/request-password-reset", { email: "a@example.com" }],
    ["password reset", (c) => c.resetPassword({ newPassword: "new", token: "t" }), "POST", "/o-id/reset-password", { token: "t" }],
    ["change password", (c) => c.changePassword({ currentPassword: "a", newPassword: "b" }), "POST", "/o-id/change-password", { newPassword: "b" }],
    ["change email", (c) => c.changeEmail({ newEmail: "b@example.com" }), "POST", "/o-id/change-email", { newEmail: "b@example.com" }],
    ["set password", (c) => c.setPassword({ newPassword: "pw" }), "POST", "/o-id/set-password", { newPassword: "pw" }],
    ["list linked accounts", (c) => c.listAccounts(), "GET", "/o-id/list-accounts"],
    ["link a social account", (c) => c.linkSocial({ provider: "twitch" }), "POST", "/o-id/link-social", { provider: "twitch" }],
    ["unlink an account", (c) => c.unlinkAccount({ providerId: "discord" }), "POST", "/o-id/unlink-account", { providerId: "discord" }],
    ["enable 2FA", (c) => c.twoFactor.enable({ password: "pw" }), "POST", "/o-id/two-factor/enable", { password: "pw" }],
    ["disable 2FA", (c) => c.twoFactor.disable({ password: "pw" }), "POST", "/o-id/two-factor/disable", { password: "pw" }],
    ["authenticator URI", (c) => c.twoFactor.getTotpUri({ password: "pw" }), "POST", "/o-id/two-factor/get-totp-uri", { password: "pw" }],
    ["verify authenticator code", (c) => c.twoFactor.verifyTotp({ code: "123456" }), "POST", "/o-id/two-factor/verify-totp", { code: "123456" }],
    [
      "verify backup code",
      (c) => c.twoFactor.verifyBackupCode({ code: "abcde-fghij" }),
      "POST",
      "/o-id/two-factor/verify-backup-code",
      { code: "abcde-fghij" },
    ],
    ["new backup codes", (c) => c.twoFactor.generateBackupCodes({ password: "pw" }), "POST", "/o-id/two-factor/generate-backup-codes", { password: "pw" }],
    ["list passkeys", (c) => c.passkey.listUserPasskeys(), "GET", "/o-id/passkey/list-user-passkeys"],
    ["rename passkey", (c) => c.passkey.updatePasskey({ id: "p", name: "Laptop" }), "POST", "/o-id/passkey/update-passkey", { id: "p", name: "Laptop" }],
    ["delete passkey", (c) => c.passkey.deletePasskey({ id: "p" }), "POST", "/o-id/passkey/delete-passkey", { id: "p" }],
    ["create organization", (c) => c.organization.create({ name: "Team", slug: "team" }), "POST", "/o-id/organization/create", { slug: "team" }],
    [
      "update organization",
      (c) => c.organization.update({ organizationId: "1", data: { bio: "Hi" } }),
      "POST",
      "/o-id/organization/update",
      { organizationId: "1" },
    ],
    ["delete organization", (c) => c.organization.delete({ organizationId: "1" }), "POST", "/o-id/organization/delete", { organizationId: "1" }],
    ["list organizations", (c) => c.organization.list(), "GET", "/o-id/organization/list"],
    ["check slug", (c) => c.organization.checkSlug({ slug: "team" }), "POST", "/o-id/organization/check-slug", { slug: "team" }],
    [
      "read organization",
      (c) => c.organization.getFullOrganization({ query: { organizationId: "1" } }),
      "GET",
      "/o-id/organization/get-full-organization?organizationId=1",
    ],
    ["list members", (c) => c.organization.listMembers({ query: { organizationId: "1" } }), "GET", "/o-id/organization/list-members?organizationId=1"],
    ["remove member", (c) => c.organization.removeMember({ memberIdOrEmail: "m" }), "POST", "/o-id/organization/remove-member", { memberIdOrEmail: "m" }],
    [
      "change member role",
      (c) => c.organization.updateMemberRole({ memberId: "m", role: "owner" }),
      "POST",
      "/o-id/organization/update-member-role",
      { role: "owner" },
    ],
    ["leave organization", (c) => c.organization.leave({ organizationId: "1" }), "POST", "/o-id/organization/leave", { organizationId: "1" }],
    ["invite", (c) => c.organization.inviteMember({ email: "b@example.com", role: "member" }), "POST", "/o-id/organization/invite-member", { role: "member" }],
    [
      "list invitations",
      (c) => c.organization.listInvitations({ query: { organizationId: "1" } }),
      "GET",
      "/o-id/organization/list-invitations?organizationId=1",
    ],
    ["list own invitations", (c) => c.organization.listUserInvitations(), "GET", "/o-id/organization/list-user-invitations"],
    ["read invitation", (c) => c.organization.getInvitation({ query: { id: "i" } }), "GET", "/o-id/organization/get-invitation?id=i"],
    ["accept invitation", (c) => c.organization.acceptInvitation({ invitationId: "i" }), "POST", "/o-id/organization/accept-invitation", { invitationId: "i" }],
    ["reject invitation", (c) => c.organization.rejectInvitation({ invitationId: "i" }), "POST", "/o-id/organization/reject-invitation", { invitationId: "i" }],
    ["cancel invitation", (c) => c.organization.cancelInvitation({ invitationId: "i" }), "POST", "/o-id/organization/cancel-invitation", { invitationId: "i" }],
    ["read profile", (c) => c.account.profile(), "GET", "/o-id/profile"],
    ["update profile", (c) => c.account.updateProfile({ bio: "Hi", picture_account: null }), "POST", "/o-id/profile", { bio: "Hi", picture_account: null }],
    ["list pictures", (c) => c.account.pictures(), "GET", "/o-id/account/pictures"],
    ["list sessions", (c) => c.account.sessions(), "GET", "/o-id/account/sessions"],
    ["sign out one session", (c) => c.account.revokeSessions({ id: "s" }), "POST", "/o-id/account/sessions/revoke", { id: "s" }],
    ["sign out everywhere", (c) => c.account.revokeSessions({ all: true }), "POST", "/o-id/account/sessions/revoke", { all: true }],
    ["read activity", (c) => c.account.activity({ before: "a", limit: 5 }), "GET", "/o-id/account/activity?before=a&limit=5"],
    ["export without confirmation", (c) => c.account.export(), "GET", "/o-id/account/export"],
    ["export with password", (c) => c.account.export({ password: "pw" }), "POST", "/o-id/account/export", { password: "pw" }],
    ["delete account", (c) => c.account.delete({ password: "pw", confirm: true }), "POST", "/o-id/account/delete", { password: "pw", confirm: true }],
  ];

  it.each(calls)("reaches the API: %s", async (_name, call, method, path, body) => {
    const sent = mockServer();
    await call(createOstheliaClient({ locale: "de" }));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.method).toBe(method);
    expect(sent[0]!.url.pathname + sent[0]!.url.search).toBe(path);
    expect(sent[0]!.headers.get(LOCALE_HEADER)).toBe("de");
    if (body) expect(sent[0]!.body).toMatchObject(body);
  });
});
