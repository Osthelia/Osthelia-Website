import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createApp } from "../app.ts";
import type { Db } from "../db/index.ts";
import { session, site } from "../db/schema/index.ts";
import { createCredentialUser, createTestDatabase } from "../db/test-database.ts";
import { loadSites } from "./auth.ts";

const gcStats = "gc-stats.test";
const other = "other.test";
const central = "auth.osthelia.test";
const secret = "test-only-secret-0123456789abcdef0123456789";
const password = "correct horse battery staple";
const keys: Record<string, string> = { [gcStats]: "gc-stats-key", [other]: "other-key" };

let db: Db;
let drop: () => Promise<void>;
let instance: ReturnType<typeof createApp>;
const siteIds = new Map<string, string>();

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  for (const host of [gcStats, other]) {
    const [created] = await db
      .insert(site)
      .values({
        host,
        slug: host.split(".")[0]!,
        name: host,
        homeUrl: `https://${host}`,
        emailFrom: `no-reply@${host}`,
        defaultLocale: "en",
        serviceKeyHash: createHash("sha256").update(keys[host]!).digest("hex"),
        serviceScopes: ["sessions:read"],
      })
      .returning();
    siteIds.set(host, created!.id);
  }
  instance = createApp({
    db,
    sites: await loadSites(db),
    centralUrl: new URL(`https://${central}`),
    passkeyRpId: "osthelia.test",
    secret,
    trustedProxies: [],
    sendEmail: async () => {},
  });
});

afterAll(() => drop?.());

let clients = 0;

/** Signs in with the password on a host, each time from another address, and returns the session cookie it sets. */
async function signIn(host: string, email: string) {
  const response = await instance.app.request(
    `https://${host}/o-id/sign-in/email`,
    { method: "POST", body: JSON.stringify({ email, password }), headers: { origin: `https://${host}`, "content-type": "application/json" } },
    { incoming: { socket: { remoteAddress: `198.51.100.${++clients}` } } } as never,
  );
  expect(response.status).toBe(200);
  return response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith("__Host-osthelia.session_token="))!
    .split(";", 1)[0]!;
}

const sessionUser = async (host: string, cookie: string) => {
  const response = await instance.app.request(`https://${host}/o-id/get-session`, { headers: { cookie } });
  return ((await response.json()) as { user: { id: string } } | null)?.user.id ?? null;
};

const check = async (cookie: string, key: string) => {
  const response = await instance.internal.request("/internal/session", { headers: { cookie, authorization: `Bearer ${key}` } });
  return ((await response.json()) as { user: { id: string } } | null)?.user.id ?? null;
};

it("stores the site a session was created on, and null for the central host", async () => {
  const { id, email } = await createCredentialUser(db, password);
  await signIn(gcStats, email);
  await signIn(central, email);
  const rows = await db.select({ siteId: session.siteId }).from(session).where(eq(session.userId, id));
  expect(rows.map((row) => row.siteId).sort()).toEqual([null, siteIds.get(gcStats)].sort());
});

it("accepts a session only on the host it was created on", async () => {
  const { id, email } = await createCredentialUser(db, password);
  const siteCookie = await signIn(gcStats, email);
  const centralCookie = await signIn(central, email);

  expect(await sessionUser(gcStats, siteCookie)).toBe(id);
  expect(await sessionUser(other, siteCookie)).toBeNull();
  expect(await sessionUser(central, siteCookie)).toBeNull();
  expect(await sessionUser(central, centralCookie)).toBe(id);
  expect(await sessionUser(gcStats, centralCookie)).toBeNull();

  expect(await check(siteCookie, keys[gcStats]!)).toBe(id);
  expect(await check(siteCookie, keys[other]!)).toBeNull();
  expect(await check(centralCookie, keys[gcStats]!)).toBeNull();
});

it("drops every foreign session cookie, whichever comes first, and keeps the host's own", async () => {
  const owner = await createCredentialUser(db, password);
  const victim = await createCredentialUser(db, password);
  const own = await signIn(gcStats, owner.email);
  const foreign = await signIn(central, victim.email);
  expect(await sessionUser(gcStats, `${foreign}; ${own}`)).toBe(owner.id);
  expect(await sessionUser(gcStats, `${own}; ${foreign}`)).toBe(owner.id);
  expect(await sessionUser(gcStats, `${foreign}; other=1`)).toBeNull();
});
