import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { loadSites } from "./auth/auth.ts";
import { group, site, user, userGroup, webhookDelivery } from "./db/schema/index.ts";
import { createTestDatabase } from "./db/test-database.ts";
import { queueGroupsChanged } from "./webhooks/queue.ts";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let internal: ReturnType<typeof createApp>["internal"];

beforeAll(async () => {
  database = await createTestDatabase();
  const siteRow = (slug: string, serviceScopes: string[]) => ({
    host: `${slug}.test`,
    slug,
    name: slug,
    homeUrl: `https://${slug}.test`,
    emailFrom: `no-reply@${slug}.test`,
    defaultLocale: "en",
    serviceScopes,
    serviceKeyHash: createHash("sha256").update(`${slug}-key`).digest("hex"),
    webhookUrl: `https://${slug}.test/webhook`,
    webhookSecret: "whsec_c2VjcmV0",
  });
  await database.db.insert(site).values([siteRow("gc-stats", ["groups:read"]), siteRow("other", ["profiles:read"])]);
  ({ internal } = createApp({
    db: database.db,
    sites: await loadSites(database.db),
    centralUrl: new URL("https://auth.osthelia.test"),
    passkeyRpId: "osthelia.test",
    secret: "test-only-secret-0123456789abcdef0123456789",
    trustedProxies: [],
    sendEmail: async () => {},
  }));
});
afterAll(async () => database.drop());

it("gives a site only its own groups, and tells the sites that read them", async () => {
  const { db } = database;
  const id = randomUUID();
  await db.insert(user).values({ id, name: "Test", email: `${id}@example.test` });
  const groups = await db
    .insert(group)
    .values([{ slug: "gc-stats:president" }, { slug: "other:admin" }])
    .returning({ id: group.id });
  await db.insert(userGroup).values(groups.map((row) => ({ userId: id, groupId: row.id })));
  const ask = (key: string) => internal.request(`/internal/users/${id}/groups`, { headers: { authorization: `Bearer ${key}` } });

  expect(await (await ask("gc-stats-key")).json()).toEqual({ groups: ["gc-stats:president"] });
  expect((await ask("other-key")).status).toBe(403);

  await queueGroupsChanged(db, id);
  expect(await db.select({ event: webhookDelivery.event }).from(webhookDelivery)).toEqual([{ event: "user.groups_changed" }]);
});
