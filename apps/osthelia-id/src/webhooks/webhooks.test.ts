import { createHmac, randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Db } from "../db/index.ts";
import { organizationSite, site, user, userSite, webhookDelivery } from "../db/schema/index.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { deliverNextWebhook } from "./delivery.ts";
import { queueOrganizationEvent, queueUserEvent } from "./queue.ts";

const secret = Buffer.alloc(32, 1);
const userId = randomUUID();
const userEvent = { type: "sessions.revoked", data: { user_id: userId } } as const;
const organizationEvent = { type: "organization.deleted", data: { organization_id: "42" } } as const;
/** The body sent for a queued event: the queue adds the time it happened. */
const sentBody = (event: object) => ({ ...event, occurred_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/) });

function testSite(slug: string, webhookSecret: string | null = `whsec_${secret.toString("base64")}`) {
  const host = `${slug}.example.test`;
  return {
    id: slug,
    host,
    slug,
    name: slug,
    homeUrl: `https://${host}`,
    emailFrom: `id@${host}`,
    defaultLocale: "en",
    webhookUrl: `https://${host}/webhook`,
    webhookSecret,
  };
}

const subscriber = testSite("subscriber");
const anotherSite = testSite("other");
const unconfigured = testSite("unconfigured", null);
let db: Db;
let drop: () => Promise<void>;

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  await db.insert(site).values([subscriber, anotherSite, unconfigured]);
  await db.insert(user).values({ id: userId, name: "Test User", email: "webhooks@example.test" });
  await db.insert(userSite).values([subscriber, unconfigured].map(({ id: siteId }) => ({ userId, siteId })));
  await db.insert(organizationSite).values([subscriber, anotherSite, unconfigured].map(({ id: siteId }) => ({ organizationId: "42", siteId })));
});
afterAll(async () => drop?.());
beforeEach(async () => {
  await db.delete(webhookDelivery);
});

it("targets user events to that user's sites and organization events to its configured sites", async () => {
  await queueUserEvent(db, userEvent);
  await queueUserEvent(db, { type: "user.deleted", data: { user_id: randomUUID() } });
  await queueOrganizationEvent(db, organizationEvent);

  const events = await db.select({ siteId: webhookDelivery.siteId, event: webhookDelivery.event, payload: webhookDelivery.payload }).from(webhookDelivery);
  expect(events).toHaveLength(3);
  expect(events).toEqual(
    expect.arrayContaining([
      { siteId: subscriber.id, event: userEvent.type, payload: sentBody(userEvent) },
      { siteId: subscriber.id, event: organizationEvent.type, payload: sentBody(organizationEvent) },
      { siteId: anotherSite.id, event: organizationEvent.type, payload: sentBody(organizationEvent) },
    ]),
  );
});

it("stamps each event with the time it was queued, the same for every site", async () => {
  const before = Date.now();
  await queueOrganizationEvent(db, organizationEvent);
  const stamps = (await db.select({ payload: webhookDelivery.payload }).from(webhookDelivery)).map(
    ({ payload }) => (payload as { occurred_at: string }).occurred_at,
  );
  expect(stamps).toHaveLength(2);
  expect(new Set(stamps).size).toBe(1);
  expect(Date.parse(stamps[0]!)).toBeGreaterThanOrEqual(before);
  expect(Date.parse(stamps[0]!)).toBeLessThanOrEqual(Date.now());
});

it("signs the exact POST body with the delivery ID, timestamp and site secret", async () => {
  await queueUserEvent(db, userEvent);
  const [delivery] = await db.select().from(webhookDelivery);
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));

  expect(await deliverNextWebhook(db, send)).toBe(true);
  expect(send).toHaveBeenCalledOnce();
  const [url, options] = send.mock.calls[0]!;
  const request = new Request(url, options);
  const timestamp = request.headers.get("webhook-timestamp");
  const body = await request.text();
  const expected = createHmac("sha256", secret).update(`${delivery!.id}.${timestamp}.${body}`).digest("base64");
  expect(request.url).toBe(subscriber.webhookUrl);
  expect(request.method).toBe("POST");
  expect(request.redirect).toBe("manual");
  expect(request.headers.get("webhook-id")).toBe(delivery!.id);
  expect(Math.abs(Number(timestamp) - Math.floor(Date.now() / 1000))).toBeLessThan(5);
  expect(request.headers.get("webhook-signature")).toBe(`v1,${expected}`);
  expect(JSON.parse(body)).toEqual(sentBody(userEvent));

  expect(await db.select().from(webhookDelivery)).toMatchObject([{ status: "delivered", attempts: 1, deliveredAt: expect.any(Date), lastError: null }]);
  expect(await deliverNextWebhook(db, send)).toBe(false);
});

it("retries network and HTTP failures with exponential backoff and stable IDs", async () => {
  await queueUserEvent(db, userEvent);
  const send = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new Error("network error"))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));

  for (const [attempts, seconds, lastError] of [
    [1, 60, "Request failed"],
    [2, 120, "HTTP 503"],
  ] as const) {
    const start = Date.now();
    expect(await deliverNextWebhook(db, send)).toBe(true);
    const [delivery] = await db.select().from(webhookDelivery);
    expect(delivery).toMatchObject({ status: "pending", attempts, lastError, deliveredAt: null });
    expect(delivery!.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(start + seconds * 1000);
    expect(delivery!.nextAttemptAt.getTime()).toBeLessThan(Date.now() + seconds * 1000 + 1000);
    expect(await deliverNextWebhook(db, send)).toBe(false);
    await db
      .update(webhookDelivery)
      .set({ nextAttemptAt: sql`now() - interval '1 second'` })
      .where(eq(webhookDelivery.id, delivery!.id));
  }

  expect(await deliverNextWebhook(db, send)).toBe(true);
  const [delivery] = await db.select().from(webhookDelivery);
  expect(delivery).toMatchObject({ status: "delivered", attempts: 3, lastError: null });
  expect(send.mock.calls.map(([, options]) => new Headers(options?.headers).get("webhook-id"))).toEqual(Array(3).fill(delivery!.id));
  // The body, its occurred_at included, is the same on every attempt.
  expect(new Set(send.mock.calls.map(([, options]) => options?.body)).size).toBe(1);
});

it("stops scheduling after the last failed attempt", async () => {
  await queueUserEvent(db, userEvent);
  await db.update(webhookDelivery).set({ attempts: 9 });
  const send = vi.fn<typeof fetch>().mockResolvedValue(Response.redirect("https://elsewhere.test"));
  expect(await deliverNextWebhook(db, send)).toBe(true);
  expect(await db.select().from(webhookDelivery)).toMatchObject([{ status: "failed", attempts: 10, lastError: "HTTP 302", deliveredAt: null }]);
  expect(await deliverNextWebhook(db, send)).toBe(false);
});

it("does not claim the same delivery in concurrent workers", async () => {
  await queueUserEvent(db, userEvent);
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<Response>();
  const send = vi.fn<typeof fetch>(() => {
    started.resolve();
    return response.promise;
  });
  const first = deliverNextWebhook(db, send);
  try {
    await Promise.race([
      started.promise,
      first.then(() => {
        throw new Error("Delivery was not sent");
      }),
    ]);
    expect(await deliverNextWebhook(db, send)).toBe(false);
  } finally {
    response.resolve(new Response(null, { status: 204 }));
    await first;
  }
  expect(send).toHaveBeenCalledOnce();
});
