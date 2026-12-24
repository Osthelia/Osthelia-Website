import { createHash, randomUUID } from "node:crypto";
import { ErrorCode, type SessionUpgradeResponse } from "@osthelia/id-contract";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { loadSites } from "./auth/auth.ts";
import type { Db } from "./db/index.ts";
import { accountActivity, session, site, user, userSite } from "./db/schema/index.ts";
import { createTestDatabase } from "./db/test-database.ts";

const origin = "https://site.test";
const secret = "test-only-secret-0123456789abcdef0123456789";
const key = "site-service-key";
const otherKey = "other-site-key";
const readOnlyKey = "read-only-key";
let db: Db;
let drop: () => Promise<void>;
let siteId: string;
let otherSiteId: string;

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const siteRow = (slug: string, serviceKey: string, serviceScopes: string[]) => ({
  host: `${slug}.test`,
  slug,
  name: slug,
  homeUrl: `https://${slug}.test`,
  emailFrom: `no-reply@${slug}.test`,
  defaultLocale: "en",
  serviceKeyHash: hash(serviceKey),
  serviceScopes,
});

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  const rows = await db
    .insert(site)
    .values([
      siteRow("site", key, ["sessions:read", "sessions:upgrade"]),
      siteRow("other", otherKey, ["sessions:read", "sessions:upgrade"]),
      siteRow("reader", readOnlyKey, ["sessions:read"]),
    ])
    .returning({ id: site.id });
  siteId = rows[0]!.id;
  otherSiteId = rows[1]!.id;
});

afterAll(async () => drop?.());
beforeEach(async () => {
  await db.delete(user);
  await db.delete(accountActivity);
});

async function server(sessionUpgradeUntil?: Date) {
  return createApp({
    db,
    sites: await loadSites(db),
    centralUrl: new URL("https://auth.osthelia.test"),
    passkeyRpId: "osthelia.test",
    secret,
    trustedProxies: [],
    sendEmail: async () => {},
    sessionUpgradeUntil,
  });
}

const open = () => server(new Date(Date.now() + 60_000));

async function createUser(name: string, sites: string[] = [siteId]) {
  const id = randomUUID();
  await db.insert(user).values({ id, name, username: name, displayUsername: name, email: `${name}@site.test` });
  if (sites.length) await db.insert(userSite).values(sites.map((site) => ({ userId: id, siteId: site })));
  return id;
}

const upgrade = (app: Awaited<ReturnType<typeof server>>, body: unknown, serviceKey: string | null = key) =>
  app.internal.request("/internal/session-upgrade", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...(serviceKey && { authorization: `Bearer ${serviceKey}` }) },
  });

const check = (app: Awaited<ReturnType<typeof server>>, cookie: string, serviceKey = key) =>
  app.internal.request("/internal/session", { headers: { authorization: `Bearer ${serviceKey}`, cookie } });

describe("upgrading a site's old login to a session", () => {
  it("creates a session on the calling site, returns it as a cookie and logs it", async () => {
    const app = await open();
    const id = await createUser("upgraded");

    const response = await upgrade(app, { user_id: id.toUpperCase() });
    expect(response.status).toBe(200);
    const { cookie } = (await response.json()) as SessionUpgradeResponse;
    expect(cookie.name).toBe("__Host-osthelia.session_token");
    expect(new Date(cookie.expires_at).getTime()).toBeGreaterThan(Date.now());

    const sessions = await db.select().from(session).where(eq(session.userId, id));
    expect(sessions).toMatchObject([{ siteId, authMethod: null }]);
    // Not a recent sign-in: nothing that needs one accepts this session.
    expect(sessions[0]!.createdAt.getTime()).toBeLessThanOrEqual(Date.now() - 24 * 60 * 60 * 1000);
    expect(cookie.value.startsWith(`${sessions[0]!.token}.`)).toBe(true);

    const header = `${cookie.name}=${encodeURIComponent(cookie.value)}`;
    expect(await (await check(app, header)).json()).toMatchObject({ user: { id }, session: { id: sessions[0]!.id } });
    // Like every site session, it only works for the site it was created for.
    expect(await (await check(app, header, otherKey)).json()).toBeNull();
    expect(await db.select().from(accountActivity).where(eq(accountActivity.userId, id))).toMatchObject([
      { type: "session.upgraded", actorUserId: null, siteId },
    ]);
  });

  it("refuses users who have not used the calling site, unknown IDs and bad bodies", async () => {
    const app = await open();
    const elsewhere = await createUser("elsewhere", [otherSiteId]);

    for (const body of [{ user_id: elsewhere }, { user_id: randomUUID() }, { user_id: "not-a-uuid" }, {}, null]) {
      const response = await upgrade(app, body);
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: ErrorCode.USER_NOT_FOUND });
    }
    expect(await db.select().from(session)).toEqual([]);
    expect(await db.select().from(accountActivity)).toEqual([]);
  });

  it("requires a valid key with the sessions:upgrade scope, on the internal port only", async () => {
    const app = await open();
    const id = await createUser("protected", [siteId, (await db.select({ id: site.id }).from(site).where(eq(site.slug, "reader")))[0]!.id]);

    expect((await upgrade(app, { user_id: id }, null)).status).toBe(401);
    expect((await upgrade(app, { user_id: id }, "wrong")).status).toBe(401);
    const denied = await upgrade(app, { user_id: id }, readOnlyKey);
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ code: ErrorCode.MISSING_SCOPE });
    const publicPort = await app.app.request(`${origin}/internal/session-upgrade`, {
      method: "POST",
      body: JSON.stringify({ user_id: id }),
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    });
    expect(publicPort.status).toBe(404);
    expect(await db.select().from(session)).toEqual([]);
  });

  it("does not exist without a window or after it ends", async () => {
    const id = await createUser("late");

    for (const app of [await server(), await server(new Date(Date.now() - 1000))]) {
      const response = await upgrade(app, { user_id: id });
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: ErrorCode.NOT_FOUND });
    }
    expect(await db.select().from(session)).toEqual([]);
  });
});
