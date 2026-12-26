import { randomUUID } from "node:crypto";
import { type OAuthProviderExtension, oauthProvider } from "@better-auth/oauth-provider";
import { passkey, type PasskeyOptions } from "@better-auth/passkey";
import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { jwt, organization, type OrganizationOptions, twoFactor, username } from "better-auth/plugins";
import { generateBackupCodes } from "./two-factor.ts";
import { usernameRules } from "./username.ts";

// Our columns on plugin tables. The plugins' own `schema` option can only rename fields, not add them.
const pluginFields = {
  id: "osthelia-fields",
  schema: {
    // Internal tools; only these may receive the user's groups.
    oauthClient: {
      fields: {
        internal: { type: "boolean", required: true, input: false, defaultValue: false },
        // Clients are closed until opened to every account or given allowed groups.
        openToAll: { type: "boolean", required: true, input: false, defaultValue: false },
      },
    },
    // The TOTP time step of the last accepted code. Each code is accepted once, and never an older one after it.
    twoFactor: { fields: { lastTotpStep: { type: "number", required: false, input: false, returned: false } } },
  },
} satisfies BetterAuthPlugin;

const optionalText = { type: "string", required: false, input: true } as const;

export const organizationOptions = {
  schema: {
    organization: {
      additionalFields: {
        socials: { type: "json", required: false, input: true },
        logoLight: optionalText,
        /** The number the organization had before IDs became UUIDs. */
        legacyId: { type: "string", required: false, input: false },
      },
    },
  },
} satisfies OrganizationOptions;

const day = 24 * 60 * 60;

/** The organization settings that need the database or email. Only the auth instance needs them. */
export type OrganizationRuntimeOptions = Pick<OrganizationOptions, "organizationHooks" | "sendInvitationEmail">;

/** The owner of every client made through the admin API, so that any Osthelia admin can manage it. */
/** What GC-Stats' API (its OAuth resource) gives out, in addition to `profile` and `email`. */
export const gcStatsApiScopes = ["linked_accounts", "player", "teams", "org", "link_player", "created_at", "sanctions"];

export const adminClientOwner = "osthelia-admins";

/** The issuer settings. Only the auth instance needs them; the schema doesn't depend on them. */
export interface IssuerOptions {
  /** The fixed `iss`, whichever host serves the request. */
  issuer: string;
  /** Who may manage OAuth clients and resources. */
  privileges: (context: { user?: { id: string }; session?: Record<string, unknown>; action?: string }) => Promise<boolean>;
  /** Adds the `groups` claim for internal clients. */
  extensions?: OAuthProviderExtension[];
}

/** Every option that shapes the database schema. The auth instance builds on these. */
export const schemaOptions = (passkeyOptions?: PasskeyOptions, issuer?: IssuerOptions, organizationRuntime?: OrganizationRuntimeOptions) =>
  ({
    basePath: "/o-id",
    advanced: {
      database: {
        generateId: () => randomUUID(),
      },
    },
    user: {
      additionalFields: {
        pronouns: { type: "string", required: false, input: false },
        bio: { type: "string", required: false, input: false },
        imageAccountId: { type: "string", required: false, input: false, returned: false },
        // Whether any email of this account was ever verified. Until then, anyone could have registered it.
        emailEverVerified: { type: "boolean", required: true, defaultValue: false, input: false, returned: false },
      },
    },
    session: {
      additionalFields: {
        // How the session was created: password, social, passkey, totp or backup_code. Null for anything else.
        authMethod: { type: "string", required: false, input: false },
        // The site whose host the session was created on; null for the central host. Only accepted there.
        siteId: { type: "string", required: false, input: false },
      },
    },
    account: {
      additionalFields: {
        providerUsername: { type: "string", required: false },
        providerImage: { type: "string", required: false, returned: false },
        // The scopes of the latest sign-in: Better Auth only updates `scope` when an account is linked.
        providerScope: { type: "string", required: false, returned: false },
      },
    },
    rateLimit: { storage: "database" },
    plugins: [
      username(usernameRules),
      // Accounts without a password (social sign-in) can turn on 2FA too.
      twoFactor({ allowPasswordless: true, backupCodeOptions: { customBackupCodesGenerate: generateBackupCodes } }),
      passkey(passkeyOptions),
      organization({ ...organizationOptions, ...organizationRuntime }),
      jwt({
        jwt: { issuer: issuer?.issuer },
        // The plugin signs the OAuth tokens and serves the JWKS. Sessions get no issuer-signed JWT in a `set-auth-jwt` header.
        disableSettingJwtHeader: true,
        // Old keys stay in the JWKS for the grace period, far longer than any token signed with them lives.
        jwks: { rotationInterval: 90 * day, gracePeriod: 30 * day },
      }),
      oauthProvider({
        loginPage: "/login",
        consentPage: "/consent",
        // The OpenID scopes, and those of GC-Stats' API for its OAuth clients. The consent page has a label for each.
        scopes: ["openid", "profile", "email", "offline_access", ...gcStatsApiScopes],
        // Without these, any signed-in user could register clients and resources.
        clientPrivileges: issuer?.privileges,
        clientReference: () => adminClientOwner,
        resourcePrivileges: issuer?.privileges,
        extensions: issuer?.extensions,
        // Some tools (Rustrak) read the email from the ID token only, never from userinfo. Same scopes as userinfo, so
        // a client learns nothing more.
        customIdTokenClaims: ({ user, scopes }) => ({
          ...(scopes.includes("email") && { email: user.email, email_verified: user.emailVerified }),
          ...(scopes.includes("profile") && { name: user.name }),
        }),
      }),
      pluginFields,
    ],
  }) satisfies BetterAuthOptions;

export type SchemaOptions = ReturnType<typeof schemaOptions>;
