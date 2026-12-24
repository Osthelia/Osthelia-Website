import type { OAuthClaimExtensionInput, OAuthProviderExtension, OAuthUserInfoExtensionInput } from "@better-auth/oauth-provider";
import { ErrorCode } from "@osthelia/id-contract";
import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { APIError } from "better-auth/api";
import { and, eq, gt, inArray, isNotNull, notExists } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { oauthAccessToken, oauthClient, oauthClientGroup, oauthRefreshToken, session, userGroup } from "../db/schema/index.ts";
import { hasEnrolledFactor, hasStrongAuth } from "./two-factor.ts";

// A client is closed unless it is open to every account: only members of its allowed groups may sign in, with 2FA or
// a passkey. Internal tools can never be open.

type Refusal = typeof ErrorCode.CLIENT_GROUP_REQUIRED | typeof ErrorCode.CLIENT_TWO_FACTOR_REQUIRED;

const isOpen = and(eq(oauthClient.openToAll, true), eq(oauthClient.internal, false));

/** Why this sign-in may not use the client, or null when it may. Offline access outlives its session. */
async function refusalFor(db: Db, clientId: string, userId: string, sessionId: unknown, offline = false): Promise<Refusal | null> {
  const [open] = await db
    .select({ id: oauthClient.id })
    .from(oauthClient)
    .where(and(eq(oauthClient.clientId, clientId), isOpen));
  if (open) return null;
  const [membership] = await db
    .select({ id: userGroup.userId })
    .from(oauthClientGroup)
    .innerJoin(userGroup, and(eq(userGroup.groupId, oauthClientGroup.groupId), eq(userGroup.userId, userId)))
    .where(eq(oauthClientGroup.clientId, clientId))
    .limit(1);
  if (!membership) return ErrorCode.CLIENT_GROUP_REQUIRED;
  // Without a session, the account still needs a factor.
  if (offline && typeof sessionId !== "string") return (await hasEnrolledFactor(db, userId)) ? null : ErrorCode.CLIENT_TWO_FACTOR_REQUIRED;
  const [signedIn] =
    typeof sessionId === "string"
      ? await db
          .select({ authMethod: session.authMethod })
          .from(session)
          .where(and(eq(session.id, sessionId), eq(session.userId, userId), gt(session.expiresAt, new Date())))
      : [];
  return signedIn && (await hasStrongAuth(db, userId, signedIn.authMethod)) ? null : ErrorCode.CLIENT_TWO_FACTOR_REQUIRED;
}

/** Deletes the user tokens that closed clients hold for accounts outside their groups. */
export async function revokeDisallowedTokens(db: Pick<Db, "select" | "delete">, of: { userId: string } | { clientId: string }) {
  for (const table of [oauthAccessToken, oauthRefreshToken]) {
    const open = db
      .select({ id: oauthClient.id })
      .from(oauthClient)
      .where(and(eq(oauthClient.clientId, table.clientId), isOpen));
    const groups = db.select({ id: oauthClientGroup.groupId }).from(oauthClientGroup).where(eq(oauthClientGroup.clientId, table.clientId));
    const membership = db
      .select({ id: userGroup.userId })
      .from(userGroup)
      .where(and(eq(userGroup.userId, table.userId), inArray(userGroup.groupId, groups)));
    const target = "userId" in of ? eq(table.userId, of.userId) : eq(table.clientId, of.clientId);
    // Client credentials tokens have no user.
    await db.delete(table).where(and(target, isNotNull(table.userId), notExists(open), notExists(membership)));
  }
}

/** Refuses the tokens and userinfo of a closed client, so a code or refresh token stops working with the access. */
export function clientAccessClaims(db: Db): OAuthProviderExtension {
  const check = async (clientId: string | undefined, userId: string | undefined, sessionId: unknown, offline: boolean) => {
    // Client credentials tokens have no user.
    const refusal = clientId && userId ? await refusalFor(db, clientId, userId, sessionId, offline) : null;
    if (refusal) throw new APIError("BAD_REQUEST", { error: "invalid_grant", error_description: "access to this client is restricted" });
    return {};
  };
  const forToken = ({ client, user, sessionId, grantType, scopes }: OAuthClaimExtensionInput) =>
    check(client.clientId, user?.id, sessionId, grantType === "refresh_token" && scopes.includes("offline_access"));
  const forUserInfo = ({ client, user, jwt, scopes }: OAuthUserInfoExtensionInput) =>
    check(client?.clientId ?? (typeof jwt.azp === "string" ? jwt.azp : undefined), user.id, jwt.sid, scopes.includes("offline_access"));
  // Without a grant type, an issued token is only being read again, and the session is not passed along.
  const forAccessToken = (input: OAuthClaimExtensionInput) => (input.grantType ? forToken(input) : {});
  return { claims: { accessToken: forAccessToken, idToken: forToken, userInfo: forUserInfo } };
}

function authorizationCode(value: string) {
  try {
    const data = JSON.parse(value) as { type?: unknown; query?: { client_id?: unknown }; userId?: unknown; sessionId?: unknown };
    const clientId = data.query?.client_id;
    if (data.type !== "authorization_code" || typeof clientId !== "string" || typeof data.userId !== "string") return null;
    return { clientId, userId: data.userId, sessionId: data.sessionId };
  } catch {
    return null;
  }
}

/**
 * Stops an authorization before its code is stored: every way of authorizing (direct, consent, after sign-in) goes
 * through that write. The browser is sent to the error page of the central host.
 */
export function clientAccessGuard(db: Db, centralUrl: URL) {
  const databaseHooks = {
    verification: {
      create: {
        before: async (data, ctx) => {
          const code = authorizationCode(data.value);
          if (!code) return;
          const refusal = await refusalFor(db, code.clientId, code.userId, code.sessionId);
          if (!refusal) return;
          const url = new URL("/error", centralUrl);
          url.searchParams.set("error", refusal.toLowerCase());
          // A redirect for page loads, the same answer as the plugin's own for fetch calls.
          const fetched = ctx?.request?.headers.get("sec-fetch-mode") === "cors" || ctx?.headers?.get("accept")?.includes("application/json");
          if (fetched) throw new APIError("OK", { redirect: true, url: url.href } as never);
          throw new APIError("FOUND", undefined, new Headers({ location: url.href }));
        },
      },
    },
  } satisfies BetterAuthOptions["databaseHooks"];

  return { id: "osthelia-client-access", init: () => ({ options: { databaseHooks } }) } satisfies BetterAuthPlugin;
}
