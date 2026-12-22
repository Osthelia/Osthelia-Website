// The browser client. Its public types are written out here instead of inferred from Better Auth, so the
// published declarations don't depend on it. Better Auth's client code is bundled into the build.
import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/client";
import { organizationClient, twoFactorClient, usernameClient } from "better-auth/client/plugins";
import {
  type AccountActivityPage,
  type AccountSession,
  type ApiError,
  LOCALE_HEADER,
  type PictureChoice,
  type Profile,
  type SocialLink,
  type SocialProvider,
} from "@osthelia/id-contract";

// Error codes and types sites need, re-exported from the bundled contract.
export * from "@osthelia/id-contract";

/** An error response. `code` is one of the contract's codes; it is missing when the server sent none. */
export interface OstheliaError extends Partial<ApiError> {
  status: number;
  statusText: string;
}

/** What every call returns instead of throwing: the data, or the error. */
export type Result<T> = { data: T; error: null } | { data: null; error: OstheliaError };

type Call<Input, Output> = (input: Input) => Promise<Result<Output>>;
type CallWithoutInput<Output> = () => Promise<Result<Output>>;
type Success = { success: boolean };

/** A user as the sign-in and session calls return them. Dates are ISO 8601 strings. */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  username?: string | null;
  displayUsername?: string | null;
  pronouns?: string | null;
  bio?: string | null;
  twoFactorEnabled?: boolean | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionData {
  user: SessionUser;
  session: { id: string; userId: string; expiresAt: string; token: string };
}

/** Confirms an action that needs more than a session: the password, or a code from the authenticator app. */
export type Confirmation = { password?: string; code?: string };

/** The answer to a sign-in. With `twoFactorRedirect`, continue with a `twoFactor.verify…` call. */
export type SignInData =
  { twoFactorRedirect: true; twoFactorMethods?: string[] } | { twoFactorRedirect?: false; redirect?: boolean; url?: string; token: string; user: SessionUser };

export interface LinkedAccountData {
  id: string;
  providerId: string;
  accountId: string;
  scopes: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PasskeyData {
  id: string;
  name?: string | null;
  deviceType: string;
  backedUp: boolean;
  createdAt: string | null;
}

export interface OrganizationData {
  id: string;
  name: string;
  slug: string;
  logo?: string | null;
  bio?: string | null;
  socials?: SocialLink[] | null;
  countryCode?: string | null;
  secondaryCountryCode?: string | null;
  createdAt: string;
}

export interface MemberData {
  id: string;
  organizationId: string;
  userId: string;
  role: string;
  createdAt: string;
  user?: { id: string; name: string; email: string; image?: string | null };
}

export interface InvitationData {
  id: string;
  organizationId: string;
  email: string;
  role: string | null;
  status: string;
  expiresAt: string;
  inviterId: string;
}

/** Fields of an organization that can be set. */
export interface OrganizationFields {
  name?: string;
  slug?: string;
  logo?: string | null;
  bio?: string | null;
  socials?: SocialLink[] | null;
  countryCode?: string | null;
  secondaryCountryCode?: string | null;
}

/** How a call that needs a fresh sign-in proves who is asking: the password, or a current authenticator code. */
export interface Reauthentication {
  password?: string;
  code?: string;
}

export interface ProfileUpdate {
  name?: string;
  username?: string;
  pronouns?: string | null;
  bio?: string | null;
  socials?: SocialLink[];
  /** The linked account whose picture to show, or `null` for none. */
  picture_account?: { provider: SocialProvider; id: string } | null;
}

/** The account export. It holds more than the profile; the rest is meant to be saved as it is. */
export interface AccountExport {
  profile: Profile;
  [section: string]: unknown;
}

export interface OstheliaClient {
  signUp: {
    email: Call<{ email: string; password: string; name: string; username?: string; callbackURL?: string }, SignInData>;
  };
  signIn: {
    email: Call<{ email: string; password: string; rememberMe?: boolean; callbackURL?: string }, SignInData>;
    username: Call<{ username: string; password: string; rememberMe?: boolean; callbackURL?: string }, SignInData>;
    /** Starts the sign-in with the provider; the browser leaves the page. */
    social: Call<
      { provider: SocialProvider; callbackURL?: string; errorCallbackURL?: string; newUserCallbackURL?: string },
      { url?: string; redirect: boolean }
    >;
    /** Asks the browser for a passkey and signs in with it. */
    passkey: (input?: { autoFill?: boolean }) => Promise<Result<{ session: SessionData["session"]; user: SessionUser }>>;
  };
  signOut: CallWithoutInput<Success>;
  getSession: CallWithoutInput<SessionData | null>;
  /** Whether nobody has this username yet. */
  isUsernameAvailable: Call<{ username: string }, { available: boolean }>;
  sendVerificationEmail: Call<{ email: string; callbackURL?: string }, Success>;
  requestPasswordReset: Call<{ email: string; redirectTo?: string }, Success>;
  resetPassword: Call<{ newPassword: string; token: string }, Success>;
  changePassword: Call<{ currentPassword: string; newPassword: string; revokeOtherSessions?: boolean }, { token: string | null; user: SessionUser }>;
  /** Needs the password or a current code. Accounts with neither must have signed in within the last 10 minutes. */
  changeEmail: Call<{ newEmail: string; callbackURL?: string } & Confirmation, Success>;
  /** Sets a password on an account that has none. Needs a code if it has 2FA, else a sign-in from the last 10 minutes. */
  setPassword: Call<{ newPassword: string; code?: string }, { status: boolean }>;
  listAccounts: CallWithoutInput<LinkedAccountData[]>;
  /** Links a social account to the signed-in user; the browser leaves the page. */
  linkSocial: Call<{ provider: SocialProvider; callbackURL?: string; errorCallbackURL?: string } & Confirmation, { url: string; redirect: boolean }>;
  unlinkAccount: Call<{ providerId: string; accountId?: string }, Success>;
  twoFactor: {
    enable: Call<{ password?: string }, { totpURI: string; backupCodes: string[] }>;
    disable: Call<{ password?: string }, Success>;
    getTotpUri: Call<{ password?: string }, { totpURI: string }>;
    verifyTotp: Call<{ code: string; trustDevice?: boolean }, { token: string; user: SessionUser }>;
    verifyBackupCode: Call<{ code: string; disableSession?: boolean; trustDevice?: boolean }, { token: string; user: SessionUser }>;
    generateBackupCodes: Call<{ password?: string }, { status: boolean; backupCodes: string[] }>;
  };
  passkey: {
    /** Asks the browser to create a passkey for the signed-in user. */
    addPasskey: (input?: { name?: string; authenticatorAttachment?: "platform" | "cross-platform" }) => Promise<Result<PasskeyData | null>>;
    listUserPasskeys: CallWithoutInput<PasskeyData[]>;
    updatePasskey: Call<{ id: string; name: string }, { passkey: PasskeyData }>;
    deletePasskey: Call<{ id: string }, Success>;
  };
  organization: {
    create: Call<OrganizationFields & { name: string; slug: string }, OrganizationData>;
    update: Call<{ organizationId: string; data: OrganizationFields }, OrganizationData>;
    delete: Call<{ organizationId: string }, OrganizationData | null>;
    list: CallWithoutInput<OrganizationData[]>;
    checkSlug: Call<{ slug: string }, { status: boolean }>;
    getFullOrganization: Call<
      { query: { organizationId?: string; organizationSlug?: string } },
      (OrganizationData & { members: MemberData[]; invitations: InvitationData[] }) | null
    >;
    listMembers: Call<{ query: { organizationId?: string; limit?: number; offset?: number } }, { members: MemberData[]; total: number }>;
    removeMember: Call<{ memberIdOrEmail: string; organizationId?: string }, { member: MemberData }>;
    updateMemberRole: Call<{ memberId: string; role: string; organizationId?: string }, MemberData>;
    leave: Call<{ organizationId: string }, MemberData>;
    inviteMember: Call<{ email: string; role: string; organizationId?: string; resend?: boolean }, InvitationData>;
    listInvitations: Call<{ query: { organizationId?: string } }, InvitationData[]>;
    listUserInvitations: CallWithoutInput<InvitationData[]>;
    getInvitation: Call<{ query: { id: string } }, InvitationData>;
    acceptInvitation: Call<{ invitationId: string }, { invitation: InvitationData; member: MemberData }>;
    rejectInvitation: Call<{ invitationId: string }, { invitation: InvitationData }>;
    cancelInvitation: Call<{ invitationId: string }, InvitationData>;
  };
  /** The account settings of the signed-in user. */
  account: {
    profile: CallWithoutInput<Profile>;
    updateProfile: Call<ProfileUpdate, Profile>;
    pictures: CallWithoutInput<PictureChoice[]>;
    sessions: CallWithoutInput<AccountSession[]>;
    /** Signs out one session by its ID, or all of them. */
    revokeSessions: Call<{ id: string } | { all: true }, Success>;
    /** One page of the account's activity; pass the previous page's `next_cursor` as `before`. */
    activity: (input?: { before?: string; limit?: number }) => Promise<Result<AccountActivityPage>>;
    /** Needs a recent sign-in. Accounts with a password or 2FA also send their password or a code. */
    export: (input?: Reauthentication) => Promise<Result<AccountExport>>;
    /** Allows `passkey.addPasskey` for a few minutes. Accounts with neither a password nor 2FA skip it. */
    confirm: Call<Reauthentication, Success>;
    /** Needs a recent sign-in, like `export`. */
    delete: Call<Reauthentication & { confirm: true }, Success>;
  };
}

export interface OstheliaClientOptions {
  /** The language the user is using on the site, for example `de` or `zh-TW`. It's sent with every request. */
  locale: string;
  /** Where Osthelia ID is reachable on the site's own origin. */
  basePath?: string;
}

type Fetch = (path: string, options: { method: "GET" | "POST"; body?: unknown; query?: unknown }) => Promise<Result<never>>;

export function createOstheliaClient({ locale, basePath = "/o-id" }: OstheliaClientOptions): OstheliaClient {
  // No baseURL: requests go to the current site's own origin.
  const auth = createAuthClient({
    basePath,
    fetchOptions: { headers: { [LOCALE_HEADER]: locale } },
    plugins: [twoFactorClient(), passkeyClient(), usernameClient(), organizationClient()],
  });
  // The plugins' methods are checked against the server by their own tests; here they only get the public types.
  const ba = auth as unknown as Omit<OstheliaClient, "account"> & { $fetch: Fetch };
  const request = ba.$fetch as unknown as <T>(path: string, options: Parameters<Fetch>[1]) => Promise<Result<T>>;

  return {
    signUp: ba.signUp,
    signIn: ba.signIn,
    signOut: ba.signOut,
    getSession: ba.getSession,
    isUsernameAvailable: ba.isUsernameAvailable,
    sendVerificationEmail: ba.sendVerificationEmail,
    requestPasswordReset: ba.requestPasswordReset,
    resetPassword: ba.resetPassword,
    changePassword: ba.changePassword,
    changeEmail: ba.changeEmail,
    setPassword: ba.setPassword,
    listAccounts: ba.listAccounts,
    linkSocial: ba.linkSocial,
    unlinkAccount: ba.unlinkAccount,
    twoFactor: ba.twoFactor,
    passkey: ba.passkey,
    organization: ba.organization,
    account: {
      profile: () => request("/profile", { method: "GET" }),
      updateProfile: (body) => request("/profile", { method: "POST", body }),
      pictures: () => request("/account/pictures", { method: "GET" }),
      sessions: () => request("/account/sessions", { method: "GET" }),
      revokeSessions: (body) => request("/account/sessions/revoke", { method: "POST", body }),
      activity: (query) => request("/account/activity", { method: "GET", query }),
      export: (body) => (body ? request("/account/export", { method: "POST", body }) : request("/account/export", { method: "GET" })),
      confirm: (body) => request("/account/confirm", { method: "POST", body }),
      delete: (body) => request("/account/delete", { method: "POST", body }),
    },
  };
}
