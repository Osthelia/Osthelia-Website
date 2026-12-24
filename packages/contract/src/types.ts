// Shapes sent by the API. Dates are ISO 8601 strings. Unset values are null, empty lists are [].

export type SocialProvider = "discord" | "twitch" | "twitter";

export interface LinkedAccount {
  provider: SocialProvider;
  /** The user's ID at the provider. */
  id: string;
  username: string | null;
}

export interface SocialLink {
  platform: string;
  handle: string;
}

export type OrganizationRole = "owner" | "member";

/** An organization the user belongs to. */
export interface OrganizationMembership {
  id: string;
  slug: string;
  role: OrganizationRole;
}

/** A user as returned in the session response and by the profile API. */
export interface Profile {
  id: string;
  email: string;
  email_verified: boolean;
  name: string;
  username: string | null;
  picture: string | null;
  pronouns: string | null;
  bio: string | null;
  /** In the user's order. */
  socials: SocialLink[];
  linked_accounts: LinkedAccount[];
  organizations: OrganizationMembership[];
}

export interface Session {
  id: string;
  expires_at: string;
}

export interface AccountSession extends Session {
  created_at: string;
  updated_at: string;
  ip_address: string | null;
  user_agent: string | null;
  auth_method: string | null;
  current: boolean;
}

export interface AccountActivityEntry {
  id: string;
  type: string;
  user_id: string | null;
  actor_user_id: string | null;
  site_id: string | null;
  ip_address: string | null;
  created_at: string;
}

export interface AccountActivityPage {
  entries: AccountActivityEntry[];
  next_cursor: string | null;
}

export interface Group {
  id: string;
  slug: string;
  description: string | null;
  member_count: number;
}

export interface GroupMember {
  user_id: string;
  name: string;
  email: string;
  added_by: string | null;
  added_at: string;
}

export interface PictureChoice extends LinkedAccount {
  picture: string | null;
  current: boolean;
}

export interface SessionResponse {
  user: Profile;
  session: Session;
}

/** A new session for a user of the site, as the cookie the site sets on its own host. */
export interface SessionUpgradeResponse {
  cookie: { name: string; value: string; expires_at: string };
}

/** The issuer and its public signing keys (a JWKS), for checking Osthelia ID access tokens. */
export interface IssuerKeys {
  issuer: string;
  keys: Record<string, unknown>[];
}

/** The claims of an Osthelia ID access token a site accepted for its own API. */
export interface AccessTokenClaims {
  /** The user's ID. */
  sub: string;
  /** The granted scopes, separated by spaces. */
  scope: string;
  /** The OAuth client the token was issued to. */
  client_id: string;
  /** Expiry, in seconds since the epoch. */
  exp: number;
}

export interface OrganizationMember {
  user_id: string;
  role: OrganizationRole;
  /** The shared roles the member holds. Owners hold none. */
  role_ids: string[];
}

/** A custom role shared by every site. What it permits is up to each site. */
export interface SharedRole {
  id: string;
  name: string;
}

export interface Organization {
  id: string;
  /** The number the organization had before IDs became UUIDs, else null. */
  legacy_id: string | null;
  slug: string;
  name: string;
  logo: string | null;
  /** The logo for light backgrounds. */
  logo_light: string | null;
  socials: SocialLink[];
  roles: SharedRole[];
  /** Empty while nobody has claimed the organization. */
  members: OrganizationMember[];
}

/** What a search answers: enough to recognize an organization and claim it. */
export interface OrganizationSummary {
  id: string;
  slug: string;
  name: string;
  logo: string | null;
  claimed: boolean;
}

export interface OrganizationClaim {
  id: string;
  organization: Pick<Organization, "id" | "slug" | "name">;
  user: { id: string; name: string; email: string };
  site: string | null;
  proof_url: string;
  message: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
}

/** An organization of the signed in user, as the account pages show it. */
export interface AccountOrganization extends Omit<Organization, "members"> {
  role: OrganizationRole;
  members: (OrganizationMember & { member_id: string; name: string; picture: string | null })[];
  /** Pending invitations. Empty for members, who can't invite. */
  invitations: { id: string; email: string }[];
}

/** An account as listed by the admin API. */
export interface AdminUser {
  id: string;
  email: string;
  email_verified: boolean;
  name: string;
  username: string | null;
  two_factor_enabled: boolean;
  osthelia_admin: boolean;
  created_at: string;
}

/** One account with everything the admin API shows about it. Tokens and secrets are never returned. */
export interface AdminUserDetail extends AdminUser {
  picture: string | null;
  pronouns: string | null;
  bio: string | null;
  has_password: boolean;
  passkey_count: number;
  active_session_count: number;
  linked_accounts: (LinkedAccount & { linked_at: string })[];
  /** Applications the user allowed to sign them in. */
  oauth_consents: { client_id: string; client_name: string | null; logo_uri: string | null; scopes: string[]; granted_at: string }[];
  groups: { id: string; slug: string; added_at: string }[];
  sites: { id: string; name: string; last_seen_at: string }[];
}

/** An Osthelia admin as listed by the admin API. */
export interface OstheliaAdmin {
  user_id: string;
  email: string;
  name: string;
  added_by: string | null;
  added_at: string;
}

/** A site row as the admin API returns it. Secrets are never returned, only whether they are set. */
export interface AdminSite {
  id: string;
  host: string;
  slug: string;
  name: string;
  home_url: string;
  page_urls: Record<string, string>;
  email_from: string;
  email_branding: Record<string, string>;
  locales: string[];
  default_locale: string;
  legal_links: Record<string, string>;
  allowed_redirect_origins: string[];
  webhook_url: string | null;
  service_scopes: string[];
  has_webhook_secret: boolean;
  has_service_key: boolean;
}

/** An OAuth client as the admin API lists it. Secrets are never returned here. */
export interface AdminOAuthClient {
  client_id: string;
  client_name: string | null;
  client_uri: string | null;
  logo_uri: string | null;
  redirect_uris: string[];
  post_logout_redirect_uris: string[];
  scope: string | null;
  grant_types: string[];
  response_types: string[];
  token_endpoint_auth_method: string | null;
  application_type: string | null;
  skip_consent: boolean;
  require_pkce: boolean;
  enable_end_session: boolean;
  disabled: boolean;
  internal: boolean;
  /** Whether every account may sign in. Never true for an internal client. */
  open_to_all: boolean;
  /** Otherwise the groups allowed to sign in. Empty: nobody. */
  allowed_group_ids: string[];
  created_at: string | null;
}

/** Answer of `GET /internal/users/:id/discord`, for Discord direct messages. */
export interface DiscordMembership {
  /** The linked Discord account, or null without one. */
  discord_id: string | null;
  /** Whether it is in the server asked about. Null when unknown: the user has to sign in with Discord again. */
  guild_member: boolean | null;
}

export interface DiscordGuild {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  /** The user's permissions in the server, as Discord's bit set in a string. */
  permissions: string;
}

/** Answer of `GET /internal/users/:id/discord/guilds`. */
export interface DiscordGuilds {
  discord_id: string | null;
  /** Null when unknown, or without a linked account. */
  guilds: DiscordGuild[] | null;
}
