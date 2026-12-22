import { and, eq, like, lt, notLike, or } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { accountActivity, oauthAccessToken, oauthClientAssertion, rateLimit, session, verification, webhookDelivery } from "../db/schema/index.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** How many rows a delete removed, from the driver's count: the rows themselves are never loaded. */
const deleted = (result: { rowCount: number | null }) => result.rowCount ?? 0;

export const ACTIVITY_RETENTION_MS = 365 * DAY_MS;
/** Admin actions (`admin.*`) are the audit trail and are kept longer. */
export const ADMIN_ACTIVITY_RETENTION_MS = 3 * 365 * DAY_MS;
export const DELIVERED_WEBHOOK_RETENTION_MS = 7 * DAY_MS;
export const FAILED_WEBHOOK_RETENTION_MS = 30 * DAY_MS;
/**
 * Rate limit counters are only read inside their window, which is at most a minute here. Anything older than a day
 * can't affect a request again.
 */
export const RATE_LIMIT_RETENTION_MS = DAY_MS;

/** Deletes the rows whose expiry lies before `now`. A row that expires exactly at `now` is still valid. */
export async function deleteExpired(db: Db, now = new Date()) {
  return {
    sessions: deleted(await db.delete(session).where(lt(session.expiresAt, now))),
    verifications: deleted(await db.delete(verification).where(lt(verification.expiresAt, now))),
    oauthAccessTokens: deleted(await db.delete(oauthAccessToken).where(lt(oauthAccessToken.expiresAt, now))),
    oauthClientAssertions: deleted(await db.delete(oauthClientAssertion).where(lt(oauthClientAssertion.expiresAt, now))),
    rateLimits: deleted(await db.delete(rateLimit).where(lt(rateLimit.lastRequest, now.getTime() - RATE_LIMIT_RETENTION_MS))),
  };
}

/** Deletes account activity older than its retention window: 365 days, or 3 years for admin actions. */
export async function pruneAccountActivity(db: Db, now = new Date()) {
  const before = (ms: number) => lt(accountActivity.createdAt, new Date(now.getTime() - ms));
  const result = await db
    .delete(accountActivity)
    .where(
      or(
        and(notLike(accountActivity.type, "admin.%"), before(ACTIVITY_RETENTION_MS)),
        and(like(accountActivity.type, "admin.%"), before(ADMIN_ACTIVITY_RETENTION_MS)),
      ),
    );
  return { accountActivity: deleted(result) };
}

/**
 * Deletes finished webhook deliveries: delivered ones after 7 days, failed ones after 30 days. Pending deliveries
 * are never deleted. A delivered row is aged by when it was delivered, a failed one by when it was created.
 */
export async function pruneWebhookDeliveries(db: Db, now = new Date()) {
  const delivered = await db
    .delete(webhookDelivery)
    .where(and(eq(webhookDelivery.status, "delivered"), lt(webhookDelivery.deliveredAt, new Date(now.getTime() - DELIVERED_WEBHOOK_RETENTION_MS))));
  const failed = await db
    .delete(webhookDelivery)
    .where(and(eq(webhookDelivery.status, "failed"), lt(webhookDelivery.createdAt, new Date(now.getTime() - FAILED_WEBHOOK_RETENTION_MS))));
  return { delivered: deleted(delivered), failed: deleted(failed) };
}
