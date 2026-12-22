// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { createElement, type ReactNode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { OstheliaClient, Result } from "./client.ts";
import {
  OstheliaProvider,
  useAccountData,
  useEmailVerification,
  useLinkedAccounts,
  useLogout,
  useOrganizationMembers,
  usePasskeyResetNotice,
  usePasskeys,
  usePasswordReset,
  useProfile,
  useSessions,
  useSession,
  useSignIn,
  useSignUp,
  useTwoFactor,
} from "./react.ts";

afterEach(cleanup);

const ok = <T>(data: T): Promise<Result<T>> => Promise.resolve({ data, error: null });
const fail = (code: string): Promise<Result<never>> =>
  Promise.resolve({ data: null, error: { status: 400, statusText: "Bad Request", code: code as never, message: "no" } });

/** A client whose every call answers with success unless a test replaces it. */
function mockClient(overrides: Record<string, unknown> = {}) {
  const fn = () => vi.fn(() => ok({ success: true }));
  const client = {
    signUp: { email: fn() },
    signIn: { email: fn(), username: fn(), social: fn(), passkey: fn() },
    signOut: fn(),
    getSession: vi.fn(() => ok(null)),
    isUsernameAvailable: vi.fn(() => ok({ available: true })),
    sendVerificationEmail: fn(),
    requestPasswordReset: fn(),
    resetPassword: fn(),
    changePassword: fn(),
    changeEmail: fn(),
    setPassword: fn(),
    listAccounts: vi.fn(() => ok([{ id: "a1", providerId: "discord" }])),
    linkSocial: fn(),
    unlinkAccount: fn(),
    twoFactor: {
      enable: vi.fn(() => ok({ totpURI: "otpauth://x", backupCodes: ["b1"] })),
      disable: fn(),
      verifyTotp: vi.fn(() => ok({ token: "t", user: { id: "u" } })),
      verifyBackupCode: vi.fn(() => ok({ token: "t", user: { id: "u" } })),
      generateBackupCodes: vi.fn(() => ok({ status: true, backupCodes: ["n1"] })),
      getTotpUri: fn(),
    },
    passkey: {
      addPasskey: vi.fn(() => ok(null)),
      listUserPasskeys: vi.fn(() => ok([{ id: "p1" }])),
      updatePasskey: fn(),
      deletePasskey: fn(),
    },
    organization: {
      getFullOrganization: vi.fn(() => ok({ id: "o1", members: [{ id: "m1" }], invitations: [] })),
      inviteMember: fn(),
      cancelInvitation: fn(),
      removeMember: fn(),
      updateMemberRole: fn(),
    },
    account: {
      profile: vi.fn(() => ok({ name: "A" })),
      updateProfile: vi.fn(() => ok({ name: "B" })),
      pictures: vi.fn(() => ok([])),
      sessions: vi.fn(() => ok([{ id: "s1" }])),
      revokeSessions: fn(),
      export: vi.fn(() => ok({ profile: {} })),
      confirm: fn(),
      delete: fn(),
    },
    ...overrides,
  };
  const wrapper = ({ children }: { children?: ReactNode }) => createElement(OstheliaProvider, { client: client as unknown as OstheliaClient }, children);
  return { client, wrapper };
}

describe("hooks", () => {
  it("need the provider", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderHook(() => useSession())).toThrow(/OstheliaProvider/);
    quiet.mockRestore();
  });

  it("useSignIn signs in and keeps the user", async () => {
    const { client, wrapper } = mockClient({
      signIn: { email: vi.fn(() => ok({ token: "t", user: { id: "u1" } })) },
    });
    const { result } = renderHook(() => useSignIn(), { wrapper });
    await act(() => result.current.withEmail({ email: "a@example.com", password: "pw" }));
    expect(client.signIn.email).toHaveBeenCalledWith({ email: "a@example.com", password: "pw" });
    expect(result.current.user).toMatchObject({ id: "u1" });
    expect(result.current.step).toBe("credentials");
  });

  it("useSignIn starts at the 2FA step after a social sign-in that asks for a code", async () => {
    const { location } = globalThis as unknown as { location: { hash: string } };
    location.hash = "#two-factor";
    const { wrapper } = mockClient();
    const { result } = renderHook(() => useSignIn(), { wrapper });
    await waitFor(() => expect(result.current.step).toBe("twoFactor"));
    location.hash = "";
  });

  it("useSignIn moves to the 2FA step and finishes with a code", async () => {
    const { client, wrapper } = mockClient({
      signIn: { email: vi.fn(() => ok({ twoFactorRedirect: true })) },
    });
    const { result } = renderHook(() => useSignIn(), { wrapper });
    await act(() => result.current.withEmail({ email: "a@example.com", password: "pw" }));
    expect(result.current.step).toBe("twoFactor");
    expect(result.current.user).toBeNull();
    await act(() => result.current.verifyTotp({ code: "123456" }));
    expect(client.twoFactor.verifyTotp).toHaveBeenCalledWith({ code: "123456" });
    expect(result.current.user).toMatchObject({ id: "u" });
  });

  it("useSignIn passes the error code on and clears it on the next try", async () => {
    const email = vi
      .fn()
      .mockReturnValueOnce(fail("INVALID_EMAIL_OR_PASSWORD"))
      .mockReturnValue(ok({ token: "t", user: { id: "u" } }));
    const { wrapper } = mockClient({ signIn: { email } });
    const { result } = renderHook(() => useSignIn(), { wrapper });
    await act(() => result.current.withEmail({ email: "a@example.com", password: "x" }));
    expect(result.current.error?.code).toBe("INVALID_EMAIL_OR_PASSWORD");
    expect(result.current.user).toBeNull();
    await act(() => result.current.withEmail({ email: "a@example.com", password: "y" }));
    expect(result.current.error).toBeNull();
  });

  it("turns a thrown call (a cancelled passkey prompt) into an error", async () => {
    const { wrapper } = mockClient({ signIn: { passkey: vi.fn(() => Promise.reject(new Error("cancelled"))) } });
    const { result } = renderHook(() => useSignIn(), { wrapper });
    await act(() => result.current.withPasskey());
    expect(result.current.error).toMatchObject({ status: 0, statusText: "cancelled" });
    expect(result.current.pending).toBe(false);
  });

  it("useSignUp, usePasswordReset and useEmailVerification", async () => {
    const { client, wrapper } = mockClient();
    const signUp = renderHook(() => useSignUp(), { wrapper });
    await act(() => signUp.result.current.signUp({ email: "a@example.com", password: "pw", name: "A" }));
    expect(client.signUp.email).toHaveBeenCalledOnce();

    const reset = renderHook(() => usePasswordReset(), { wrapper });
    await act(() => reset.result.current.request({ email: "a@example.com" }));
    expect(reset.result.current.requested).toBe(true);
    await act(() => reset.result.current.reset({ newPassword: "n", token: "t" }));
    expect(reset.result.current.done).toBe(true);

    const verify = renderHook(() => useEmailVerification(), { wrapper });
    await act(() => verify.result.current.resend({ email: "a@example.com" }));
    expect(verify.result.current.sent).toBe(true);
  });

  it("useSession loads on mount", async () => {
    const { wrapper } = mockClient({ getSession: vi.fn(() => ok({ user: { id: "u" }, session: {} })) });
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(result.current.session).toMatchObject({ user: { id: "u" } }));
  });

  it("useLogout signs out the site", async () => {
    const { client, wrapper } = mockClient();
    const { result } = renderHook(() => useLogout(), { wrapper });
    await act(() => result.current.signOut());
    expect(client.signOut).toHaveBeenCalledOnce();
    expect(result.current.done).toBe(true);
  });

  it("useProfile loads and reloads after an update", async () => {
    const { client, wrapper } = mockClient();
    const { result } = renderHook(() => useProfile(), { wrapper });
    await waitFor(() => expect(result.current.profile).toMatchObject({ name: "A" }));
    await act(() => result.current.update({ name: "B" }));
    expect(client.account.updateProfile).toHaveBeenCalledWith({ name: "B" });
    expect(client.account.profile).toHaveBeenCalledTimes(2);
  });

  it("useTwoFactor keeps the set-up until it is confirmed", async () => {
    const { wrapper } = mockClient();
    const { result } = renderHook(() => useTwoFactor(), { wrapper });
    await act(() => result.current.enable({ password: "pw" }));
    expect(result.current.setup).toEqual({ totpURI: "otpauth://x", backupCodes: ["b1"] });
    await act(() => result.current.confirm({ code: "123456" }));
    expect(result.current.setup).toBeNull();
    await act(() => result.current.regenerateBackupCodes({ password: "pw" }));
    expect(result.current.backupCodes).toEqual(["n1"]);
  });

  it("list hooks reload after a change", async () => {
    const { client, wrapper } = mockClient();
    const passkeys = renderHook(() => usePasskeys(), { wrapper });
    await waitFor(() => expect(passkeys.result.current.passkeys).toHaveLength(1));
    await act(() => passkeys.result.current.remove({ id: "p1" }));
    expect(client.passkey.deletePasskey).toHaveBeenCalledWith({ id: "p1" });
    expect(client.passkey.listUserPasskeys).toHaveBeenCalledTimes(2);

    const sessions = renderHook(() => useSessions(), { wrapper });
    await waitFor(() => expect(sessions.result.current.sessions).toHaveLength(1));
    await act(() => sessions.result.current.revokeAll());
    expect(client.account.revokeSessions).toHaveBeenCalledWith({ all: true });

    const linked = renderHook(() => useLinkedAccounts(), { wrapper });
    await waitFor(() => expect(linked.result.current.accounts).toHaveLength(1));
    await act(() => linked.result.current.unlink({ providerId: "discord" }));
    expect(client.unlinkAccount).toHaveBeenCalledWith({ providerId: "discord" });
  });

  it("a failed change does not reload and keeps the error", async () => {
    const { client, wrapper } = mockClient({ account: { sessions: vi.fn(() => ok([])), revokeSessions: vi.fn(() => fail("SESSION_NOT_FOUND")) } });
    const { result } = renderHook(() => useSessions(), { wrapper });
    await waitFor(() => expect(result.current.sessions).toEqual([]));
    await act(() => result.current.revoke("s1"));
    expect(client.account.sessions).toHaveBeenCalledOnce();
    expect(result.current.error?.code).toBe("SESSION_NOT_FOUND");
  });

  it("usePasskeys confirms the password before adding, and stops when it is refused", async () => {
    const { client, wrapper } = mockClient();
    const { result } = renderHook(() => usePasskeys(), { wrapper });
    await act(() => result.current.add({ name: "Laptop", password: "pw" }));
    expect(client.account.confirm).toHaveBeenCalledWith({ password: "pw" });
    expect(client.passkey.addPasskey).toHaveBeenCalledWith({ name: "Laptop" });

    vi.mocked(client.account.confirm).mockImplementationOnce(() => fail("INVALID_PASSWORD"));
    await act(() => result.current.add({ password: "wrong" }));
    expect(client.passkey.addPasskey).toHaveBeenCalledOnce();
    expect(result.current.error?.code).toBe("INVALID_PASSWORD");
  });

  it("useAccountData exports and deletes with confirmation", async () => {
    const { client, wrapper } = mockClient();
    const { result } = renderHook(() => useAccountData(), { wrapper });
    await act(() => result.current.exportData({ password: "pw" }));
    expect(result.current.data).toEqual({ profile: {} });
    await act(() => result.current.deleteAccount({ password: "pw" }));
    expect(client.account.delete).toHaveBeenCalledWith({ password: "pw", confirm: true });
  });

  it("hides previous members when switching organizations and ignores late responses", async () => {
    const slow = Promise.withResolvers<Result<unknown>>();
    const getFullOrganization = vi
      .fn()
      .mockResolvedValueOnce(await ok({ members: [{ id: "first" }] }))
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(await ok({ members: [{ id: "last" }] }));
    const { wrapper } = mockClient({ organization: { getFullOrganization } });
    const { result, rerender } = renderHook((id: string) => useOrganizationMembers(id), { wrapper, initialProps: "a" });
    await waitFor(() => expect(result.current.members[0]?.id).toBe("first"));
    rerender("b");
    expect(result.current.members).toEqual([]);
    rerender("c");
    await waitFor(() => expect(result.current.members[0]?.id).toBe("last"));
    expect(getFullOrganization).toHaveBeenLastCalledWith({ query: { organizationId: "c" } });
    await act(async () => slow.resolve(ok({ members: [{ id: "stale" }] })));
    expect(result.current.members[0]?.id).toBe("last");
  });

  it("keeps a refresh pending when an older session request fails", async () => {
    const first = Promise.withResolvers<Result<unknown>>();
    const second = Promise.withResolvers<Result<unknown>>();
    const { wrapper } = mockClient({ getSession: vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise) });
    const { result } = renderHook(() => useSession(), { wrapper });
    act(() => {
      void result.current.refresh();
    });
    await act(async () => first.resolve(fail("SESSION_NOT_FOUND")));
    expect(result.current.pending).toBe(true);
    expect(result.current.error).toBeNull();
    await act(async () => second.resolve(ok(null)));
    expect(result.current.pending).toBe(false);
  });

  it("useOrganizationMembers manages members of one organization", async () => {
    const { client, wrapper } = mockClient();
    const { result } = renderHook(() => useOrganizationMembers("o1"), { wrapper });
    await waitFor(() => expect(result.current.members).toHaveLength(1));
    await act(() => result.current.invite({ email: "b@example.com", role: "member" }));
    expect(client.organization.inviteMember).toHaveBeenCalledWith({ email: "b@example.com", role: "member", organizationId: "o1" });
    await act(() => result.current.removeMember("m1"));
    expect(client.organization.removeMember).toHaveBeenCalledWith({ memberIdOrEmail: "m1", organizationId: "o1" });
    expect(client.organization.getFullOrganization).toHaveBeenCalledTimes(3);
  });

  it("usePasskeyResetNotice shows once and closes after a passkey is added", async () => {
    const { client, wrapper } = mockClient();
    const onDismiss = vi.fn();
    const hidden = renderHook(() => usePasskeyResetNotice({ applies: false }), { wrapper });
    expect(hidden.result.current.visible).toBe(false);

    const { result } = renderHook(() => usePasskeyResetNotice({ applies: true, onDismiss }), { wrapper });
    expect(result.current.visible).toBe(true);
    await act(() => result.current.addPasskey());
    expect(client.passkey.addPasskey).toHaveBeenCalledOnce();
    expect(result.current.visible).toBe(false);
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});

describe("a form built on the hooks", () => {
  function LoginForm() {
    const signIn = useSignIn();
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    return createElement(
      "form",
      {
        onSubmit: (event: { preventDefault(): void }) => {
          event.preventDefault();
          void signIn.withEmail({ email, password });
        },
      },
      createElement("label", { htmlFor: "email" }, "Email"),
      createElement("input", { id: "email", type: "email", value: email, onChange: (e: { target: { value: string } }) => setEmail(e.target.value) }),
      createElement("label", { htmlFor: "password" }, "Password"),
      createElement("input", {
        id: "password",
        type: "password",
        value: password,
        onChange: (e: { target: { value: string } }) => setPassword(e.target.value),
      }),
      createElement("button", { type: "submit", disabled: signIn.pending }, "Log in"),
      signIn.error ? createElement("p", { role: "alert" }, signIn.error.code) : null,
    );
  }

  it("shows the error code for the site to translate and has no accessibility violations", async () => {
    const { client, wrapper } = mockClient({ signIn: { email: vi.fn(() => fail("INVALID_EMAIL_OR_PASSWORD")) } });
    const { container } = render(createElement(LoginForm), { wrapper });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "pw" } });
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    await screen.findByText("INVALID_EMAIL_OR_PASSWORD");
    expect(client.signIn.email).toHaveBeenCalledWith({ email: "a@example.com", password: "pw" });
    expect((await axe(container)).violations).toEqual([]);
  });
});
