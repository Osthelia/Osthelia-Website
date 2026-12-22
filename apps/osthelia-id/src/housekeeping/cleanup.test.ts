import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../db/index.ts";
import {
  accountActivity,
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  rateLimit,
  session,
  site,
  verification,
  webhookDelivery,
} from "../db/schema/index.ts";
import { adminId, seed } from "../db/seed-data.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { deleteExpired, pruneAccountActivity, pruneWebhookDeliveries } from "./cleanup.ts";

let db: Db;
let drop: () => Promise<void>;

const now = new Date("2026-12-14T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const ago = (days: number) => new Date(now.getTime() - days * DAY);
const ahead = (days: number) => new Date(now.getTime() + days * DAY);

const ids = async <T extends { id: unknown }>(query: Promise<T[]>) => (await query).map((row) => row.id).sort();

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  await seed(db, "test-only-password");
  await db.insert(oauthClient).values({ id: "client", clientId: "client-id", redirectUris: [] });
  await db.insert(site).values({
    id: "site",
    host: "webhooks.test",
    slug: "webhooks-test",
    name: "Webhooks test",
    homeUrl: "https://webhooks.test",
    emailFrom: "no-reply@webhooks.test",
    defaultLocale: "en",
  });
});

afterAll(() => drop());

describe("deleteExpired", () => {
  it("removes expired rows of each kind and keeps the current ones", async () => {
    await db.insert(session).values([
      { id: "expired-session", token: "expired-token", userId: adminId, expiresAt: ago(1) },
      { id: "active-session", token: "active-token", userId: adminId, expiresAt: ahead(1) },
    ]);
    await db.insert(verification).values([
      { id: "expired-verification", identifier: "expired@example.test", value: "a", expiresAt: ago(1) },
      { id: "active-verification", identifier: "active@example.test", value: "b", expiresAt: ahead(1) },
    ]);
    await db.insert(oauthAccessToken).values([
      { id: "expired-access", token: "expired-access", clientId: "client-id", expiresAt: ago(1), createdAt: ago(2), scopes: [] },
      { id: "active-access", token: "active-access", clientId: "client-id", expiresAt: ahead(1), createdAt: now, scopes: [] },
    ]);
    await db.insert(oauthClientAssertion).values([
      { id: "expired-assertion", expiresAt: ago(1) },
      { id: "active-assertion", expiresAt: ahead(1) },
    ]);
    await db.insert(rateLimit).values([
      { id: "stale-limit", key: "stale", count: 1, lastRequest: ago(2).getTime() },
      { id: "recent-limit", key: "recent", count: 1, lastRequest: now.getTime() - 1000 },
    ]);

    expect(await deleteExpired(db, now)).toEqual({
      sessions: 1,
      verifications: 1,
      oauthAccessTokens: 1,
      oauthClientAssertions: 1,
      rateLimits: 1,
    });

    expect(await ids(db.select({ id: session.id }).from(session))).toContain("active-session");
    expect(await ids(db.select({ id: session.id }).from(session))).not.toContain("expired-session");
    expect(await ids(db.select({ id: verification.id }).from(verification))).toEqual(["active-verification"]);
    expect(await ids(db.select({ id: oauthAccessToken.id }).from(oauthAccessToken))).toEqual(["active-access"]);
    expect(await ids(db.select({ id: oauthClientAssertion.id }).from(oauthClientAssertion))).toEqual(["active-assertion"]);
    expect(await ids(db.select({ id: rateLimit.id }).from(rateLimit))).toEqual(["recent-limit"]);
  });

  it("does nothing when run again", async () => {
    expect(await deleteExpired(db, now)).toEqual({
      sessions: 0,
      verifications: 0,
      oauthAccessTokens: 0,
      oauthClientAssertions: 0,
      rateLimits: 0,
    });
  });

  it("keeps a row that expires exactly at the cut-off", async () => {
    await db.insert(session).values({ id: "boundary-session", token: "boundary-token", userId: adminId, expiresAt: now });

    expect(await deleteExpired(db, now)).toMatchObject({ sessions: 0 });
    expect(await ids(db.select({ id: session.id }).from(session))).toContain("boundary-session");
  });
});

describe("pruneAccountActivity", () => {
  it("removes activity older than 365 days", async () => {
    await db.insert(accountActivity).values([
      { id: "old-activity", type: "login", createdAt: ago(366) },
      { id: "young-activity", type: "login", createdAt: ago(364) },
    ]);

    expect(await pruneAccountActivity(db, now)).toEqual({ accountActivity: 1 });
    expect(await ids(db.select({ id: accountActivity.id }).from(accountActivity))).toContain("young-activity");
    expect(await ids(db.select({ id: accountActivity.id }).from(accountActivity))).not.toContain("old-activity");
  });

  it("keeps admin actions for 3 years", async () => {
    await db.insert(accountActivity).values([
      { id: "old-admin", type: "admin.user.deleted", createdAt: ago(3 * 365 + 1) },
      { id: "young-admin", type: "admin.user.deleted", createdAt: ago(366) },
    ]);

    expect(await pruneAccountActivity(db, now)).toEqual({ accountActivity: 1 });
    const kept = await ids(db.select({ id: accountActivity.id }).from(accountActivity));
    expect(kept).toContain("young-admin");
    expect(kept).not.toContain("old-admin");
  });
});

describe("pruneWebhookDeliveries", () => {
  const delivery = (id: string, status: "pending" | "delivered" | "failed", createdAt: Date, deliveredAt: Date | null) => ({
    id,
    siteId: "site",
    event: "user.updated",
    payload: {},
    status,
    createdAt,
    deliveredAt,
  });

  it("removes delivered rows after 7 days, failed rows after 30 days and never pending ones", async () => {
    await db
      .insert(webhookDelivery)
      .values([
        delivery("delivered-old", "delivered", ago(10), ago(8)),
        delivery("delivered-recent", "delivered", ago(10), ago(6)),
        delivery("failed-old", "failed", ago(31), null),
        delivery("failed-recent", "failed", ago(20), null),
        delivery("pending-old", "pending", ago(90), null),
      ]);

    expect(await pruneWebhookDeliveries(db, now)).toEqual({ delivered: 1, failed: 1 });
    expect(await ids(db.select({ id: webhookDelivery.id }).from(webhookDelivery))).toEqual(["delivered-recent", "failed-recent", "pending-old"].sort());
  });
});
