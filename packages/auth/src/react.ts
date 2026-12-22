// Sites supply the UI and translate error.code.
import { createContext, createElement, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import type {
  AccountExport,
  InvitationData,
  LinkedAccountData,
  MemberData,
  OrganizationData,
  OstheliaClient,
  OstheliaError,
  PasskeyData,
  ProfileUpdate,
  Reauthentication,
  Result,
  SessionData,
  Confirmation,
  SessionUser,
  SignInData,
} from "./client.ts";
import type { AccountSession, PictureChoice, Profile, SocialProvider } from "@osthelia/id-contract";

export type { OstheliaError, Result } from "./client.ts";

const ClientContext = createContext<OstheliaClient | null>(null);

/** Gives the hooks below the client from `createOstheliaClient`. Create the client once, outside the render. */
export function OstheliaProvider({ client, children }: { client: OstheliaClient; children?: ReactNode }) {
  return createElement(ClientContext.Provider, { value: client }, children);
}

export function useOstheliaClient(): OstheliaClient {
  const client = useContext(ClientContext);
  if (!client) throw new Error("Wrap the page in <OstheliaProvider client={...}>.");
  return client;
}

/** Normalize exceptions to the API error shape. */
const failure = (cause: unknown): OstheliaError => ({
  status: 0,
  statusText: cause instanceof Error ? cause.message : "Request failed",
});

/** Only the latest call updates shared state. Each caller still gets its own result. */
function useCall() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<OstheliaError | null>(null);
  const latest = useRef(0);
  const run = useCallback(async <T>(call: () => Promise<Result<T>>, onSuccess?: (data: T) => void): Promise<Result<T>> => {
    const id = ++latest.current;
    setPending(true);
    setError(null);
    let result: Result<T>;
    try {
      result = await call();
    } catch (cause) {
      result = { data: null, error: failure(cause) };
    }
    if (id !== latest.current) return result;
    if (!result.error) onSuccess?.(result.data);
    setError(result.error);
    setPending(false);
    return result;
  }, []);
  return { pending, error, run };
}

/** Reload on key changes and hide data from the previous key. */
function useLoaded<T>(load: () => Promise<Result<T>>, key?: string) {
  const { pending, error, run } = useCall();
  const [loaded, setLoaded] = useState<{ key?: string; data: T } | null>(null);
  const latest = useRef({ load, key });
  latest.current = { load, key };
  const reload = useCallback(async () => {
    const { load, key } = latest.current;
    return run(load, (data) => setLoaded({ key, data }));
  }, [run]);
  useEffect(() => {
    void reload();
  }, [reload, key]);
  return { data: loaded && loaded.key === key ? loaded.data : null, pending, error, reload };
}

/** Runs an action and, if it worked, reloads the list it changed. */
function useActions(loaded: { reload: () => Promise<unknown> }, call: ReturnType<typeof useCall>) {
  return async <T>(action: () => Promise<Result<T>>) => {
    const result = await call.run(action);
    if (!result.error) await loaded.reload();
    return result;
  };
}

// ---------------------------------------------------------------- sign in

export type SignInStep = "credentials" | "twoFactor";

/** The login block: password, passkey and social sign-in, and the 2FA step after a password or social sign-in. */
export function useSignIn() {
  const client = useOstheliaClient();
  const { pending, error, run } = useCall();
  const [step, setStep] = useState<SignInStep>("credentials");
  const [user, setUser] = useState<SessionUser | null>(null);
  // A social sign-in of an account with 2FA comes back to the login page with this in the hash.
  useEffect(() => {
    // Typed here: the package is built without the DOM types.
    const { location } = globalThis as { location?: { hash: string } };
    if (location?.hash.slice(1).split("&").includes("two-factor")) setStep("twoFactor");
  }, []);

  const finish = (result: Result<SignInData | { user: SessionUser }>) => {
    if (result.error) return result;
    if ("twoFactorRedirect" in result.data && result.data.twoFactorRedirect) setStep("twoFactor");
    else if ("user" in result.data) setUser(result.data.user);
    return result;
  };
  const sign = async (call: () => Promise<Result<SignInData | { user: SessionUser }>>) => finish(await run(call));

  return {
    /** `twoFactor` after a password or social sign-in for an account with 2FA: ask for a code, then call `verifyTotp` or `verifyBackupCode`. */
    step,
    /** Set once the user is signed in. Send them on to where they were going. */
    user,
    pending,
    error,
    withEmail: (input: { email: string; password: string; rememberMe?: boolean; callbackURL?: string }) => sign(() => client.signIn.email(input)),
    withUsername: (input: { username: string; password: string; rememberMe?: boolean; callbackURL?: string }) => sign(() => client.signIn.username(input)),
    withPasskey: (input?: { autoFill?: boolean }) => sign(() => client.signIn.passkey(input)),
    /** The browser leaves the page for the provider. */
    withSocial: (input: { provider: SocialProvider; callbackURL?: string; errorCallbackURL?: string; newUserCallbackURL?: string }) =>
      run(() => client.signIn.social(input)),
    verifyTotp: (input: { code: string; trustDevice?: boolean }) => sign(() => client.twoFactor.verifyTotp(input)),
    verifyBackupCode: (input: { code: string; trustDevice?: boolean }) => sign(() => client.twoFactor.verifyBackupCode(input)),
  };
}

export function useSignUp() {
  const client = useOstheliaClient();
  const { pending, error, run } = useCall();
  return {
    pending,
    error,
    signUp: (input: { email: string; password: string; name: string; username?: string; callbackURL?: string }) => run(() => client.signUp.email(input)),
    isUsernameAvailable: (username: string) => client.isUsernameAvailable({ username }),
  };
}

/** Request a reset link and redeem its token. */
export function usePasswordReset() {
  const client = useOstheliaClient();
  const { pending, error, run } = useCall();
  const [requested, setRequested] = useState(false);
  const [done, setDone] = useState(false);
  return {
    pending,
    error,
    /** True even for unknown addresses. */
    requested,
    done,
    request: async (input: { email: string; redirectTo?: string }) => {
      const result = await run(() => client.requestPasswordReset(input));
      if (!result.error) setRequested(true);
      return result;
    },
    reset: async (input: { newPassword: string; token: string }) => {
      const result = await run(() => client.resetPassword(input));
      if (!result.error) setDone(true);
      return result;
    },
  };
}

/** Resend the verification link. The server handles confirmation. */
export function useEmailVerification() {
  const client = useOstheliaClient();
  const { pending, error, run } = useCall();
  const [sent, setSent] = useState(false);
  return {
    pending,
    error,
    sent,
    resend: async (input: { email: string; callbackURL?: string }) => {
      const result = await run(() => client.sendVerificationEmail(input));
      if (!result.error) setSent(true);
      return result;
    },
  };
}

/** The signed-in session, or `null` when there is none. */
export function useSession() {
  const client = useOstheliaClient();
  const { data, pending, error, reload } = useLoaded<SessionData | null>(() => client.getSession());
  return { session: data, pending, error, refresh: reload };
}

/**
 * The logout confirmation. This ends the session on the current site; the next "Log in" shows the form instead of
 * signing straight back in.
 */
export function useLogout() {
  const client = useOstheliaClient();
  const { pending, error, run } = useCall();
  const [done, setDone] = useState(false);
  return {
    pending,
    error,
    done,
    signOut: async () => {
      const result = await run(() => client.signOut());
      if (!result.error) setDone(true);
      return result;
    },
  };
}

// ---------------------------------------------------------------- account settings

/** The profile section: the profile, the pictures to choose from, and saving changes. */
export function useProfile() {
  const client = useOstheliaClient();
  const profile = useLoaded<Profile>(() => client.account.profile());
  const pictures = useLoaded<PictureChoice[]>(() => client.account.pictures());
  const call = useCall();
  return {
    profile: profile.data,
    pictures: pictures.data,
    pending: profile.pending || pictures.pending || call.pending,
    error: call.error ?? profile.error ?? pictures.error,
    update: async (input: ProfileUpdate) => {
      const result = await call.run(() => client.account.updateProfile(input));
      if (!result.error) await Promise.all([profile.reload(), pictures.reload()]);
      return result;
    },
  };
}

/** The email and password sections. */
export function useCredentials() {
  const client = useOstheliaClient();
  const { pending, error, run } = useCall();
  return {
    pending,
    error,
    /** A confirmed address approves the change first, then the new one is confirmed through a link sent to it. */
    changeEmail: (input: { newEmail: string; callbackURL?: string } & Confirmation) => run(() => client.changeEmail(input)),
    changePassword: (input: { currentPassword: string; newPassword: string; revokeOtherSessions?: boolean }) => run(() => client.changePassword(input)),
    /** For accounts that have no password yet, such as those created through Discord. */
    setPassword: (input: { newPassword: string; code?: string }) => run(() => client.setPassword(input)),
  };
}

/** The 2FA section. `enable` returns the authenticator URI and the backup codes; `confirm` finishes the set-up. */
export function useTwoFactor() {
  const client = useOstheliaClient();
  const { pending, error, run } = useCall();
  const [setup, setSetup] = useState<{ totpURI: string; backupCodes: string[] } | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  return {
    pending,
    error,
    /** Set between `enable` and `confirm`: show the URI as a QR code and the backup codes. */
    setup,
    /** The newest backup codes, once `regenerateBackupCodes` has run. */
    backupCodes,
    enable: async (input: { password?: string }) => {
      const result = await run(() => client.twoFactor.enable(input));
      if (!result.error) setSetup(result.data);
      return result;
    },
    confirm: async (input: { code: string }) => {
      const result = await run(() => client.twoFactor.verifyTotp(input));
      if (!result.error) setSetup(null);
      return result;
    },
    disable: (input: { password?: string }) => run(() => client.twoFactor.disable(input)),
    regenerateBackupCodes: async (input: { password?: string }) => {
      const result = await run(() => client.twoFactor.generateBackupCodes(input));
      if (!result.error) setBackupCodes(result.data.backupCodes);
      return result;
    },
  };
}

/** Confirms the password or code when one is given, then asks the browser for the passkey. */
async function addConfirmedPasskey(client: OstheliaClient, { password, code, ...input }: NewPasskey & Confirmation = {}) {
  if (password !== undefined || code !== undefined) {
    const confirmed = await client.account.confirm({ password, code });
    if (confirmed.error) return confirmed;
  }
  return client.passkey.addPasskey(input);
}

type NewPasskey = { name?: string; authenticatorAttachment?: "platform" | "cross-platform" };

export function usePasskeys() {
  const client = useOstheliaClient();
  const loaded = useLoaded<PasskeyData[]>(() => client.passkey.listUserPasskeys());
  const call = useCall();
  const act = useActions(loaded, call);
  return {
    passkeys: loaded.data,
    pending: loaded.pending || call.pending,
    error: call.error ?? loaded.error,
    /** Asks the browser to create a passkey. Needs the password or a two-factor code, if the account has one. */
    add: (input?: NewPasskey & Confirmation) => act(() => addConfirmedPasskey(client, input)),
    rename: (input: { id: string; name: string }) => act(() => client.passkey.updatePasskey(input)),
    remove: (input: { id: string }) => act(() => client.passkey.deletePasskey(input)),
  };
}

/**
 * The notice for people whose passkeys were reset in the move to Osthelia ID. The site knows who they are and passes
 * `applies`; `onDismiss` is where it remembers that the notice was seen, so it only shows once.
 */
export function usePasskeyResetNotice({ applies, onDismiss }: { applies: boolean; onDismiss?: () => void }) {
  const client = useOstheliaClient();
  const { pending, error, run } = useCall();
  const [dismissed, setDismissed] = useState(false);
  const dismiss = () => {
    setDismissed(true);
    onDismiss?.();
  };
  return {
    visible: applies && !dismissed,
    pending,
    error,
    dismiss,
    /** Adds a new passkey and closes the notice. */
    addPasskey: async (input?: { name?: string } & Confirmation) => {
      const result = await run(() => addConfirmedPasskey(client, input));
      if (!result.error) dismiss();
      return result;
    },
  };
}

export function useLinkedAccounts() {
  const client = useOstheliaClient();
  const loaded = useLoaded<LinkedAccountData[]>(() => client.listAccounts());
  const call = useCall();
  const act = useActions(loaded, call);
  return {
    accounts: loaded.data,
    pending: loaded.pending || call.pending,
    error: call.error ?? loaded.error,
    /** The browser leaves the page for the provider. */
    link: (input: { provider: SocialProvider; callbackURL?: string; errorCallbackURL?: string } & Confirmation) => call.run(() => client.linkSocial(input)),
    unlink: (input: { providerId: string; accountId?: string }) => act(() => client.unlinkAccount(input)),
  };
}

export function useSessions() {
  const client = useOstheliaClient();
  const loaded = useLoaded<AccountSession[]>(() => client.account.sessions());
  const call = useCall();
  const act = useActions(loaded, call);
  return {
    sessions: loaded.data,
    pending: loaded.pending || call.pending,
    error: call.error ?? loaded.error,
    revoke: (id: string) => act(() => client.account.revokeSessions({ id })),
    revokeAll: () => act(() => client.account.revokeSessions({ all: true })),
  };
}

/** The data export and account deletion sections. Both need a recent sign-in, so pass the password or a code. */
export function useAccountData() {
  const client = useOstheliaClient();
  const { pending, error, run } = useCall();
  const [data, setData] = useState<AccountExport | null>(null);
  return {
    pending,
    error,
    /** The latest export, to offer as a download. */
    data,
    exportData: async (input?: Reauthentication) => {
      const result = await run(() => client.account.export(input));
      if (!result.error) setData(result.data);
      return result;
    },
    deleteAccount: (input: Reauthentication) => run(() => client.account.delete({ ...input, confirm: true })),
  };
}

// ---------------------------------------------------------------- organizations

/** Member management for owners: members, pending invitations, invite and remove. */
export function useOrganizationMembers(organizationId: string) {
  const client = useOstheliaClient();
  const loaded = useLoaded<(OrganizationData & { members: MemberData[]; invitations: InvitationData[] }) | null>(
    () => client.organization.getFullOrganization({ query: { organizationId } }),
    organizationId,
  );
  const call = useCall();
  const act = useActions(loaded, call);
  return {
    organization: loaded.data,
    members: loaded.data?.members ?? [],
    invitations: loaded.data?.invitations ?? [],
    pending: loaded.pending || call.pending,
    error: call.error ?? loaded.error,
    invite: (input: { email: string; role: string; resend?: boolean }) => act(() => client.organization.inviteMember({ ...input, organizationId })),
    cancelInvitation: (invitationId: string) => act(() => client.organization.cancelInvitation({ invitationId })),
    removeMember: (memberIdOrEmail: string) => act(() => client.organization.removeMember({ memberIdOrEmail, organizationId })),
    setRole: (input: { memberId: string; role: string }) => act(() => client.organization.updateMemberRole({ ...input, organizationId })),
  };
}
