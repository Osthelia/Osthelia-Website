import type { LinkedAccount, Organization, Profile } from "./types.ts";

// Signing follows Standard Webhooks (https://www.standardwebhooks.com):
// signature = base64(HMAC-SHA256(key, `${id}.${timestamp}.${body}`))
// - id, timestamp: the values of the headers below; body: the raw request body
// - key: the site's secret without its prefix, base64-decoded
// - the signature header holds one or more "v1,<signature>" entries, separated by spaces
// Receivers reject timestamps outside the tolerance and delivery IDs they have already seen.

export const WebhookHeader = {
  ID: "webhook-id",
  /** Unix time in seconds. */
  TIMESTAMP: "webhook-timestamp",
  SIGNATURE: "webhook-signature",
} as const;

export const WEBHOOK_SIGNATURE_VERSION = "v1";
export const WEBHOOK_SECRET_PREFIX = "whsec_";
export const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

/** `data` of each event. Snapshots show the state after the change. */
export interface WebhookPayloads {
  "user.updated": { user: Profile };
  "user.deleted": { user_id: string };
  "sessions.revoked": { user_id: string };
  /** Sent to sites with `groups:read`, which then read the current groups. */
  "user.groups_changed": { user_id: string };
  "account.linked": { user: Profile; account: LinkedAccount };
  "account.unlinked": { user: Profile; account: LinkedAccount };
  "organization.created": { organization: Organization };
  "organization.updated": { organization: Organization };
  "organization.deleted": { organization_id: string };
  "organization.member.added": { organization: Organization; user_id: string };
  "organization.member.removed": { organization: Organization; user_id: string };
  "organization.member.role_changed": { organization: Organization; user_id: string };
}

export type WebhookEventType = keyof WebhookPayloads;

/**
 * Request body of a delivery. Narrow `data` by checking `type`.
 * `occurred_at` is when the event happened (ISO 8601, milliseconds). Retries keep it, so a site can skip a snapshot
 * older than the last one it applied. Events from one request can share a millisecond.
 */
export type WebhookEvent = {
  [Type in WebhookEventType]: { type: Type; occurred_at: string; data: WebhookPayloads[Type] };
}[WebhookEventType];
