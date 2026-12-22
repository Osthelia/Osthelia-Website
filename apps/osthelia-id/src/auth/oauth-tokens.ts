import { eq } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { oauthAccessToken, oauthRefreshToken } from "../db/schema/index.ts";

/**
 * Deletes the OAuth tokens of a user, or of one session. `offline_access` refresh tokens outlive their session, so
 * ending sessions alone would leave them usable.
 */
export async function revokeOAuthTokens(db: Pick<Db, "delete">, of: { userId: string } | { sessionId: string }) {
  for (const table of [oauthAccessToken, oauthRefreshToken]) {
    await db.delete(table).where("userId" in of ? eq(table.userId, of.userId) : eq(table.sessionId, of.sessionId));
  }
}
