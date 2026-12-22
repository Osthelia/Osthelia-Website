import { createHmac } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { WEBHOOK_SECRET_PREFIX, WEBHOOK_SIGNATURE_VERSION, WebhookHeader } from "@osthelia/id-contract";
import { and, eq, lte, sql } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { site, webhookDelivery } from "../db/schema/index.ts";
import { isSecureUrl } from "../host.ts";

const pollIntervalMs = 1_000;
const requestTimeoutMs = 5_000;
const maxAttempts = 10;
const minuteMs = 60_000;

function signingKey(secret: string | null) {
  if (!secret?.startsWith(WEBHOOK_SECRET_PREFIX)) return;
  const encoded = secret.slice(WEBHOOK_SECRET_PREFIX.length);
  const key = Buffer.from(encoded, "base64");
  if (key.length && key.toString("base64").replace(/=+$/, "") === encoded.replace(/=+$/, "")) return key;
}

async function sendWebhook(url: URL, key: Buffer, id: string, payload: unknown, send: typeof fetch) {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1_000));
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
  try {
    const response = await send(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [WebhookHeader.ID]: id,
        [WebhookHeader.TIMESTAMP]: timestamp,
        [WebhookHeader.SIGNATURE]: `${WEBHOOK_SIGNATURE_VERSION},${signature}`,
      },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
    if (response.body) void response.body.cancel().catch(() => {});
    return response.ok ? null : `HTTP ${response.status}`;
  } catch (error) {
    return error instanceof Error && error.name === "TimeoutError" ? "Request timed out" : "Request failed";
  }
}

/** Sends one due delivery. A crash before commit leaves it available with the same delivery ID. */
export function deliverNextWebhook(db: Db, send = fetch): Promise<boolean> {
  return db.transaction(async (tx) => {
    // Hold only the delivery row during the bounded HTTP request. Other workers can take other rows.
    const [delivery] = await tx
      .select({
        id: webhookDelivery.id,
        payload: webhookDelivery.payload,
        attempts: webhookDelivery.attempts,
        url: site.webhookUrl,
        secret: site.webhookSecret,
      })
      .from(webhookDelivery)
      .innerJoin(site, eq(site.id, webhookDelivery.siteId))
      .where(and(eq(webhookDelivery.status, "pending"), lte(webhookDelivery.nextAttemptAt, sql`now()`)))
      .orderBy(webhookDelivery.nextAttemptAt, webhookDelivery.createdAt, webhookDelivery.id)
      .limit(1)
      .for("update", { of: webhookDelivery, skipLocked: true });
    if (!delivery) return false;

    const url = delivery.url ? URL.parse(delivery.url) : null;
    const key = signingKey(delivery.secret);
    const validUrl = url && isSecureUrl(url) && !url.username && !url.password;
    const attempts = delivery.attempts + 1;
    const lastError = validUrl && key ? await sendWebhook(url, key, delivery.id, delivery.payload, send) : "Invalid site webhook configuration";
    const now = new Date();
    const status = lastError === null ? "delivered" : attempts >= maxAttempts ? "failed" : "pending";
    const retryDelay = Math.min(2 ** (attempts - 1), 60) * minuteMs;
    await tx
      .update(webhookDelivery)
      .set({
        status,
        attempts,
        deliveredAt: status === "delivered" ? now : null,
        nextAttemptAt: status === "pending" ? new Date(now.getTime() + retryDelay) : now,
        lastError,
      })
      .where(eq(webhookDelivery.id, delivery.id));
    return true;
  });
}

export async function runWebhookWorker(db: Db, signal: AbortSignal) {
  while (!signal.aborted) {
    try {
      if (await deliverNextWebhook(db)) continue;
    } catch (error) {
      console.error("Could not process webhook delivery:", error instanceof Error ? error.name : "Unknown error");
    }
    await sleep(pollIntervalMs, undefined, { signal }).catch((error: unknown) => {
      if (!signal.aborted) throw error;
    });
  }
}
