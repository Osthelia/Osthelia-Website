import { createLocalJWKSet, errors, type JWK, jwtVerify } from "jose";
import {
  type AccessTokenClaims,
  type ApiError,
  type DiscordGuilds,
  type DiscordMembership,
  ErrorCode,
  type IssuerKeys,
  type Organization,
  type OrganizationSummary,
  type OrganizationRole,
  type Profile,
  SESSION_COOKIE,
  type SessionResponse,
  type SessionUpgradeResponse,
  WEBHOOK_SECRET_PREFIX,
  WEBHOOK_SIGNATURE_VERSION,
  WEBHOOK_TOLERANCE_SECONDS,
  type WebhookEvent,
  type WebhookEventType,
  WebhookHeader,
  type WebhookPayloads,
} from "@osthelia/id-contract";
import { trimTrailingSlashes } from "./url.ts";

// Error codes and types sites need, re-exported from the bundled contract.
export * from "@osthelia/id-contract";

export interface OstheliaServerOptions {
  /** Osthelia ID's in-cluster URL, for example `http://osthelia-id.osthelia.svc.cluster.local:3003`. */
  internalUrl: string;
  /** The service key registered for this site. */
  serviceKey: string;
  /** The site's webhook secret (`whsec_...`). Only needed by `webhookHandler`. All options are checked on first use. */
  webhookSecret?: string;
}

/** Anything with a `get` for request headers: `Headers`, or what Next's `headers()` returns. */
export interface RequestHeaders {
  get(name: string): string | null;
}

/** An error response from Osthelia ID. */
export class OstheliaError extends Error implements ApiError {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "OstheliaError";
  }
}

type OrganizationFields = Pick<Organization, "name" | "slug" | "logo" | "logo_light" | "socials">;

export type NewOrganization = Pick<Organization, "name" | "slug"> & {
  /**
   * The user who becomes the owner. Without one the organization waits to be claimed, which needs the
   * `organizations:unclaimed` scope.
   */
  owner_user_id?: string;
} & { [Field in Exclude<keyof OrganizationFields, "name" | "slug">]?: NonNullable<OrganizationFields[Field]> };

/** The fields to change. `null` clears a field. */
export type OrganizationUpdate = Partial<OrganizationFields>;

export interface NewOrganizationClaim {
  user_id: string;
  /** An https link showing the user speaks for the organization, such as its Discord server or X account. */
  proof_url: string;
  message?: string;
}

// Handler names for each event. `satisfies` makes a new event in the contract a type error here.
const handlerNames = {
  "user.updated": "onUserUpdated",
  "user.deleted": "onUserDeleted",
  "sessions.revoked": "onSessionsRevoked",
  "user.groups_changed": "onUserGroupsChanged",
  "account.linked": "onAccountLinked",
  "account.unlinked": "onAccountUnlinked",
  "organization.created": "onOrganizationCreated",
  "organization.updated": "onOrganizationUpdated",
  "organization.deleted": "onOrganizationDeleted",
  "organization.member.added": "onOrganizationMemberAdded",
  "organization.member.removed": "onOrganizationMemberRemoved",
  "organization.member.role_changed": "onOrganizationMemberRoleChanged",
} as const satisfies Record<WebhookEventType, `on${string}`>;

/**
 * Handlers for the events a site cares about. Events without a handler are acknowledged and ignored.
 * The second argument is the whole event, with `occurred_at` to skip snapshots older than the last one applied.
 */
export type WebhookHandlers = {
  [Type in WebhookEventType as (typeof handlerNames)[Type]]?: (data: WebhookPayloads[Type], event: Extract<WebhookEvent, { type: Type }>) => unknown;
};

const organizationPath = (id: string) => `/organizations/${encodeURIComponent(id)}`;
const memberPath = (id: string, userId: string) => `${organizationPath(id)}/members/${encodeURIComponent(userId)}`;
const rolePath = (id: string, roleId: string) => `${organizationPath(id)}/roles/${encodeURIComponent(roleId)}`;

/** How soon the issuer's keys are fetched again for a token signed with a key not seen yet (a key rotation). */
const keysRefreshMs = 30_000;

/** A session check that takes longer counts as signed out. */
const sessionTimeoutMs = 500;

/** The same for the calls a page or API request of the site waits on: the session upgrade and the issuer's keys. */
const blockingTimeoutMs = 2_000;

function sessionToken(cookieHeader: string | null) {
  for (const part of cookieHeader?.split(";") ?? []) {
    const separator = part.indexOf("=");
    if (separator > 0 && part.slice(0, separator).trim() === SESSION_COOKIE) return part.slice(separator + 1).trim() || undefined;
  }
}

const isSessionResponse = (body: unknown): body is SessionResponse => {
  const { user, session } = (body ?? {}) as Partial<Record<keyof SessionResponse, { id?: unknown }>>;
  return typeof user?.id === "string" && typeof session?.id === "string";
};

const decodeBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

function signingKey(secret: string | undefined) {
  if (secret?.startsWith(WEBHOOK_SECRET_PREFIX)) {
    try {
      const key = decodeBase64(secret.slice(WEBHOOK_SECRET_PREFIX.length));
      if (key.length > 0) return crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    } catch {
      // Not base64: reported below.
    }
  }
  throw new Error(`webhookSecret must be the site's webhook secret, starting with ${WEBHOOK_SECRET_PREFIX}`);
}

// Constant time for strings of the same length. The length of a signature is no secret.
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

async function verifySignature(key: CryptoKey, content: string, header: string) {
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(content));
  const expected = btoa(String.fromCharCode(...new Uint8Array(signature)));
  // Check every entry, so the time taken doesn't tell which one matched.
  let valid = false;
  for (const entry of header.split(" ")) {
    const separator = entry.indexOf(",");
    if (entry.slice(0, separator) === WEBHOOK_SIGNATURE_VERSION && safeEqual(entry.slice(separator + 1), expected)) valid = true;
  }
  return valid;
}

const reply = (status: number) => new Response(null, { status });

/** Webhook bodies are small JSON snapshots; anything larger is refused before it is read in full. */
const maxWebhookBytes = 1024 * 1024;

// The body as text, or null when it is larger than the limit.
async function readBody(request: Request, limit: number) {
  if (Number(request.headers.get("content-length") ?? 0) > limit) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(chunk.value);
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

// Checked on first use, not on creation: secrets are often only set at runtime, not while the site is built.
function connection({ internalUrl, serviceKey }: OstheliaServerOptions) {
  const base = URL.parse(internalUrl);
  if (!base || (base.protocol !== "http:" && base.protocol !== "https:") || base.search || base.hash || base.username || base.password) {
    throw new Error("internalUrl must be an http or https URL without credentials, query or fragment");
  }
  if (!serviceKey) throw new Error("serviceKey is required");
  return { root: trimTrailingSlashes(base.href), authorization: `Bearer ${serviceKey}` };
}

export function createOstheliaServer(options: OstheliaServerOptions) {
  let checked: ReturnType<typeof connection> | undefined;

  // `no-store`: frameworks that cache fetch (Next) must never share a response between requests.
  // `redirect: "error"`: the service key and the cookie are only ever sent to the internal URL.
  // Throws on invalid options before anything is sent.
  const request = (path: string, init: Omit<RequestInit, "headers"> & { headers?: Record<string, string> } = {}) => {
    const { root, authorization } = (checked ??= connection(options));
    return fetch(`${root}/internal${path}`, {
      ...init,
      headers: { authorization, ...(init.body !== undefined && { "content-type": "application/json" }), ...init.headers },
      cache: "no-store",
      redirect: "error",
    });
  };

  async function call<T>(method: string, path: string, body: unknown, timeoutMs?: number): Promise<T> {
    const signal = timeoutMs === undefined ? undefined : AbortSignal.timeout(timeoutMs);
    const response = await request(path, { method, body: JSON.stringify(body), signal });
    const json = (await response.json().catch(() => undefined)) as unknown;
    if (response.ok) return json as T;
    const error = (json ?? {}) as Partial<ApiError>;
    throw new OstheliaError(response.status, error.code ?? ErrorCode.UNKNOWN_ERROR, error.message);
  }

  type Keys = { issuer: string; keySet: ReturnType<typeof createLocalJWKSet>; fetchedAt: number };
  let keys: Promise<Keys> | undefined;
  // One fetch at a time; a failed one is forgotten, so the next token tries again.
  function loadKeys(): Promise<Keys> {
    keys = call<IssuerKeys>("GET", "/jwks", undefined, blockingTimeoutMs).then(({ issuer, keys }) => ({
      issuer,
      keySet: createLocalJWKSet({ keys: keys as JWK[] }),
      fetchedAt: Date.now(),
    }));
    keys.catch(() => (keys = undefined));
    return keys;
  }

  // Fails closed: anything but a valid token is refused.
  async function verifyAccessToken(token: string, audience: string): Promise<AccessTokenClaims | null> {
    try {
      let current = await (keys ?? loadKeys());
      // Only access tokens (`at+jwt`): an ID token is signed with the same keys.
      const verify = ({ issuer, keySet }: Keys) => jwtVerify(token, keySet, { issuer, audience, typ: "at+jwt", requiredClaims: ["sub", "exp"] });
      let result;
      try {
        result = await verify(current);
      } catch (error) {
        if (!(error instanceof errors.JWKSNoMatchingKey) || Date.now() - current.fetchedAt < keysRefreshMs) throw error;
        current = await loadKeys();
        result = await verify(current);
      }
      const { sub, scope, client_id, exp } = result.payload;
      if (typeof sub !== "string" || typeof scope !== "string" || typeof client_id !== "string" || typeof exp !== "number") return null;
      // A client credentials token is the client's own, for no user: its subject is the client.
      if (sub === client_id) return null;
      return { sub, scope, client_id, exp };
    } catch (error) {
      if (!(error instanceof errors.JOSEError)) console.error("Osthelia ID access token check failed", error);
      return null;
    }
  }

  // Fails closed: anything but a session from a clean answer within the time limit is signed out.
  async function checkSession(cookieHeader: string | null): Promise<SessionResponse | null> {
    const token = sessionToken(cookieHeader);
    if (!token) return null;
    // Invalid options are a deployment error, not Osthelia ID being down: they throw instead of signing out.
    checked ??= connection(options);
    try {
      const response = await request("/session", {
        // Only the session cookie: the site's other cookies are none of Osthelia ID's business.
        headers: { cookie: `${SESSION_COOKIE}=${token}` },
        signal: AbortSignal.timeout(sessionTimeoutMs),
      });
      if (response.status === 401 || response.status === 403) {
        const { code } = ((await response.json().catch(() => undefined)) ?? {}) as Partial<ApiError>;
        console.error(`Osthelia ID refused the session check (${code ?? response.status}): check the service key and its scopes`);
      }
      if (!response.ok) return null;
      const body: unknown = await response.json();
      return isSessionResponse(body) ? body : null;
    } catch {
      return null;
    }
  }

  // One check per request: frameworks hand out the same headers object for the whole request.
  const sessions = new WeakMap<RequestHeaders, Promise<SessionResponse | null>>();

  return {
    /** The signed-in user and session, or null. Skips the call without a session cookie. */
    getSession(headers: RequestHeaders): Promise<SessionResponse | null> {
      let session = sessions.get(headers);
      if (!session) {
        session = checkSession(headers.get("cookie"));
        sessions.set(headers, session);
      }
      return session;
    },

    /** Creates or updates the site's own row for the signed-in user. */
    async ensureSiteUser<Result>(session: SessionResponse, upsert: (user: Profile) => Result | Promise<Result>): Promise<Result> {
      return upsert(session.user);
    },

    /**
     * A new session for a user of this site, as the cookie to set, for a valid login cookie of the site's own from
     * before its move to Osthelia ID. Checking that cookie is the site's job. Only while Osthelia ID allows it, and
     * only for users who have used the site. Needs the `sessions:upgrade` scope.
     */
    upgradeSession: (userId: string) => call<SessionUpgradeResponse>("POST", "/session-upgrade", { user_id: userId }, blockingTimeoutMs),

    /**
     * The claims of an Osthelia ID access token for this site's own API (`audience`, its resource identifier): signed by
     * Osthelia ID, unexpired and for a user. Null for anything else. The issuer's keys are fetched with the service key
     * and kept.
     */
    verifyAccessToken: (token: string, { audience }: { audience: string }) => verifyAccessToken(token, audience),

    admin: {
      /** Ends all of the user's sessions on every site. Only for users who have used this site. Needs the `sessions:revoke` scope. */
      async revokeSessions(userId: string): Promise<void> {
        await call("POST", `/users/${encodeURIComponent(userId)}/revoke-sessions`, undefined);
      },
    },

    profiles: {
      /** Profiles of up to 100 users. Unknown IDs are left out. Needs the `profiles:read` scope. */
      async byIds(ids: readonly string[]): Promise<Profile[]> {
        return (await call<{ users: Profile[] }>("POST", "/profiles", { ids })).users;
      },
    },

    groups: {
      /** The user's groups named after this site (`<site slug>:...`). Needs the `groups:read` scope. */
      ofUser: (userId: string) => call<{ groups: string[] }>("GET", `/users/${encodeURIComponent(userId)}/groups`, undefined),
    },

    discord: {
      /** The servers of the user's linked Discord account, with their permissions. Needs the `discord:read` scope. */
      guilds: (userId: string) => call<DiscordGuilds>("GET", `/users/${encodeURIComponent(userId)}/discord/guilds`, undefined),

      /**
       * The user's linked Discord account and whether it is in the server `guildId`, to know who can get a direct
       * message. Needs the `discord:read` scope.
       */
      membership: (userId: string, guildId: string) =>
        call<DiscordMembership>("GET", `/users/${encodeURIComponent(userId)}/discord?guild_id=${encodeURIComponent(guildId)}`, undefined),
    },

    organizations: {
      /** Searches all organizations by name or slug (2 characters or more). Needs the `organizations:read` scope. */
      search: (query: string) => call<OrganizationSummary[]>("GET", `/organizations?query=${encodeURIComponent(query)}`, undefined),
      /** An organization that is on the site. Needs the `organizations:read` scope. */
      get: (id: string) => call<Organization>("GET", organizationPath(id), undefined),
      /** The same, found by the number it had before IDs became UUIDs. Needs the `organizations:read` scope. */
      getByLegacyId: (legacyId: string) => call<Organization>("GET", `/organizations/legacy/${encodeURIComponent(legacyId)}`, undefined),
      /** Creates an organization on the site. Needs the `organizations:create` scope. */
      create: (organization: NewOrganization) => call<Organization>("POST", "/organizations", organization),
      /** Puts an existing organization on the site, for one of its owners. Needs the `organizations:create` scope. */
      attach: (id: string, ownerUserId: string) => call<Organization>("POST", `${organizationPath(id)}/sites`, { user_id: ownerUserId }),
      /**
       * Removes the organization from the site. `deleted` tells whether that was its only site, so it no longer exists.
       * Needs the `organizations:delete` scope.
       */
      remove: (id: string) => call<{ deleted: boolean }>("DELETE", organizationPath(id), undefined),
      /** Asks to become the owner of an organization without one. Needs the `organizations:create` scope. */
      claim: (id: string, claim: NewOrganizationClaim) => call<{ success: true }>("POST", `${organizationPath(id)}/claims`, claim),
      /** Needs the `organizations:update` scope. */
      update: (id: string, update: OrganizationUpdate) => call<Organization>("PATCH", organizationPath(id), update),
      /** Adds a user to the organization. Needs the `organizations:members` scope. */
      addMember: (id: string, userId: string, role: OrganizationRole) =>
        call<Organization>("POST", `${organizationPath(id)}/members`, { user_id: userId, role }),
      /** Changes a member's role. The last owner can't become a member. Needs the `organizations:members` scope. */
      updateMemberRole: (id: string, userId: string, role: OrganizationRole) => call<Organization>("PATCH", memberPath(id, userId), { role }),
      /** Removes a member. The last owner can't be removed. Needs the `organizations:members` scope. */
      removeMember: (id: string, userId: string) => call<Organization>("DELETE", memberPath(id, userId), undefined),
      /** Creates a role shared by every site. Needs the `organizations:members` scope, like the other role calls. */
      createRole: (id: string, name: string) => call<Organization>("POST", `${organizationPath(id)}/roles`, { name }),
      renameRole: (id: string, roleId: string, name: string) => call<Organization>("PATCH", rolePath(id, roleId), { name }),
      deleteRole: (id: string, roleId: string) => call<Organization>("DELETE", rolePath(id, roleId), undefined),
      /** Replaces the roles a member holds. Owners hold none. */
      setMemberRoles: (id: string, userId: string, roleIds: string[]) => call<Organization>("PUT", `${memberPath(id, userId)}/roles`, { role_ids: roleIds }),
    },

    /**
     * A route handler for Osthelia ID's webhooks, for example `export const POST = ostheliaServer.webhookHandler({ ... })`.
     * Checks the signature and the timestamp and runs each delivery at most once. A handler that throws answers 500,
     * so Osthelia ID retries the delivery later. Bodies over 1 MiB are refused with 413.
     *
     * Repeats are only detected within one process: the IDs of handled deliveries are kept in memory. A site with
     * several instances can receive the same delivery once per instance, so its handlers must be safe to run again.
     */
    webhookHandler(handlers: WebhookHandlers): (request: Request) => Promise<Response> {
      let key: Promise<CryptoKey> | undefined;
      // Delivery IDs already handled, until their timestamp is too old to pass the check anyway.
      const handled = new Map<string, number>();
      const running = new Set<string>();

      return async (request) => {
        // Throws on an invalid secret, so the route fails loudly instead of answering as if the delivery were bad.
        key ??= signingKey(options.webhookSecret);
        const id = request.headers.get(WebhookHeader.ID);
        const timestamp = request.headers.get(WebhookHeader.TIMESTAMP);
        const signature = request.headers.get(WebhookHeader.SIGNATURE);
        if (!id || !signature || !/^\d{1,12}$/.test(timestamp ?? "")) return reply(400);
        const sentAt = Number(timestamp);
        if (Math.abs(Date.now() / 1000 - sentAt) > WEBHOOK_TOLERANCE_SECONDS) return reply(400);

        const body = await readBody(request, maxWebhookBytes);
        if (body === null) return reply(413);
        if (!(await verifySignature(await key, `${id}.${timestamp}.${body}`, signature))) return reply(401);

        const now = Date.now();
        for (const [seen, expiresAt] of handled) if (expiresAt < now) handled.delete(seen);
        // Kept until the newest signed copy seen is too old to pass the timestamp check.
        const remember = () => handled.set(id, Math.max(handled.get(id) ?? 0, (sentAt + WEBHOOK_TOLERANCE_SECONDS) * 1000));
        // A repeat of a handled delivery is acknowledged without running it again; one still running is retried later.
        if (handled.has(id)) {
          remember();
          return reply(200);
        }
        if (running.has(id)) return reply(409);

        let event: { type?: unknown; data?: unknown };
        try {
          event = JSON.parse(body) as typeof event;
        } catch {
          return reply(400);
        }
        if (typeof event?.type !== "string" || typeof event.data !== "object" || event.data === null) return reply(400);
        const name = Object.hasOwn(handlerNames, event.type) ? handlerNames[event.type as WebhookEventType] : undefined;
        const handler = name && (handlers[name] as ((data: unknown, event: unknown) => unknown) | undefined);

        running.add(id);
        try {
          await handler?.(event.data, event);
          remember();
          return reply(200);
        } catch (error) {
          console.error(`Osthelia ID webhook ${event.type} failed:`, error);
          return reply(500);
        } finally {
          running.delete(id);
        }
      };
    },
  };
}

export type OstheliaServer = ReturnType<typeof createOstheliaServer>;
