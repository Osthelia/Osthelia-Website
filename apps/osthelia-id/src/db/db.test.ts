import { randomUUID } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { organization } from "better-auth/plugins";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { organizationOptions, schemaOptions } from "../auth/options.ts";
import { assertLocalDatabase, type Db } from "./index.ts";
import { migrateDb, resetDb } from "./migrations.ts";
import * as schema from "./schema/index.ts";
import { adminId, seed } from "./seed-data.ts";
import { createTestDatabase } from "./test-database.ts";

let db: Db;
let testUrl: string;
let drop: () => Promise<void>;

beforeAll(async () => {
  ({ db, url: testUrl, drop } = await createTestDatabase());
});

afterAll(() => drop());

describe("migrations", () => {
  const tables = async () => {
    const { rows } = await db.execute(sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`);
    return rows.map((row) => row.tablename);
  };

  it("apply on an empty database, again after a reset, and only once", async () => {
    await resetDb(db);
    expect(await tables()).toEqual([]);

    await migrateDb(db);
    await migrateDb(db);

    expect(await tables()).toEqual(expect.arrayContaining(["user", "session", "site", "user_site", "account_activity", "webhook_delivery", "osthelia_admin"]));
  });

  it("index session tokens, user_site and account_activity", async () => {
    const { rows } = await db.execute(sql`SELECT indexdef FROM pg_indexes WHERE tablename IN ('session', 'user_site', 'account_activity')`);
    const indexes = rows.map((row) => String(row.indexdef)).join("\n");

    expect(indexes).toContain("ON public.session USING btree (token)");
    expect(indexes).toContain("ON public.user_site USING btree (user_id, site_id)");
    expect(indexes).toContain("ON public.user_site USING btree (site_id)");
    expect(indexes).toContain("ON public.account_activity USING btree (user_id, created_at)");
    expect(indexes).toContain("ON public.account_activity USING btree (created_at)");
  });

  /** Runs `test` on a database migrated up to, without, the migration `tag`. The database is migrated fully after. */
  async function beforeMigration(tag: string, test: () => Promise<void>) {
    const all = fileURLToPath(new URL("../../migrations", import.meta.url));
    const before = await mkdtemp(join(tmpdir(), "osthelia-migrations-"));
    try {
      const journal = JSON.parse(await readFile(join(all, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
      const index = journal.entries.findIndex((entry) => entry.tag === tag);
      journal.entries = journal.entries.slice(0, index);
      await mkdir(join(before, "meta"));
      await writeFile(join(before, "meta/_journal.json"), JSON.stringify(journal));
      for (const entry of journal.entries) await copyFile(join(all, `${entry.tag}.sql`), join(before, `${entry.tag}.sql`));

      await resetDb(db);
      await migrate(db, { migrationsFolder: before });
      await test();
    } finally {
      await rm(before, { recursive: true });
      await resetDb(db);
      await migrateDb(db);
    }
  }

  const insertUser = (username: string | null) =>
    db.execute(sql`INSERT INTO "user" (id, name, email, username) VALUES (${randomUUID()}, 'Twin', ${`${randomUUID()}@example.com`}, ${username})`);

  it("refuse to make usernames case-insensitive while some differ only in case", () =>
    beforeMigration("0008_username_case_insensitive", async () => {
      for (const username of ["Twin", "twin", "Other"]) await insertUser(username);

      await expect(migrateDb(db)).rejects.toMatchObject({ cause: { message: "Usernames that differ only in case: 'Twin', 'twin'" } });

      await db.execute(sql`UPDATE "user" SET username = 'twin_2' WHERE username = 'twin'`);
      await migrateDb(db);
      const { rows } = await db.execute(sql`SELECT indexdef FROM pg_indexes WHERE indexname = 'user_username_lower_idx'`);
      expect(rows).toEqual([{ indexdef: expect.stringContaining('UNIQUE INDEX user_username_lower_idx ON public."user" USING btree (lower(username))') }]);
    }));

  it("lowercase usernames for the username plugin and keep them as typed beside", () =>
    beforeMigration("0009_username_plugin", async () => {
      for (const username of ["MixedCase", "lower", null]) await insertUser(username);

      await migrateDb(db);
      const { rows } = await db.execute(sql`SELECT username, display_username FROM "user" ORDER BY display_username NULLS LAST`);
      expect(rows).toEqual([
        { username: "lower", display_username: "lower" },
        { username: "mixedcase", display_username: "MixedCase" },
        { username: null, display_username: null },
      ]);
    }));
});

describe("seed", () => {
  it("creates two sites and one admin, however often it runs", async () => {
    await seed(db, "test-password-1234");
    await seed(db, "test-password-1234");

    expect(await db.$count(schema.site)).toBe(2);
    expect(await db.select({ userId: schema.ostheliaAdmin.userId }).from(schema.ostheliaAdmin)).toEqual([{ userId: adminId }]);
  });

  it("keeps the activity log without the user when an account is deleted", async () => {
    const [row] = await db.insert(schema.user).values({ id: randomUUID(), name: "Gone", email: "gone@example.com" }).returning();
    await db.insert(schema.accountActivity).values({ userId: row!.id, actorUserId: row!.id, type: "login" });

    await db.delete(schema.user).where(eq(schema.user.id, row!.id));

    expect(await db.select().from(schema.accountActivity)).toEqual([expect.objectContaining({ userId: null, actorUserId: null, type: "login" })]);
  });
});

describe("Better Auth through the Drizzle adapter", () => {
  /** An organization ID the next create call should use instead of the sequence. */
  let givenId: string | undefined;
  const options = schemaOptions();
  const plugins = options.plugins.map((plugin) =>
    plugin.id === "organization"
      ? organization({
          ...organizationOptions,
          organizationHooks: { beforeCreateOrganization: async () => (givenId ? { data: { id: givenId } } : undefined) },
        })
      : plugin,
  );

  const createAuth = () =>
    betterAuth({
      ...options,
      plugins,
      database: drizzleAdapter(db, { provider: "pg", schema }),
      baseURL: "http://localhost:3000",
      secret: "test-only-secret-0123456789abcdef0123456789",
      emailAndPassword: { enabled: true },
      rateLimit: { ...options.rateLimit, enabled: true },
    });
  let auth: ReturnType<typeof createAuth>;
  let userId: string;
  let headers: Headers;

  beforeAll(async () => {
    auth = createAuth();
    const signUp = await auth.api.signUpEmail({
      body: { name: "Ada", email: "ada@example.com", password: "test-password-1234" },
      returnHeaders: true,
    });
    userId = signUp.response.user.id;
    headers = new Headers({
      cookie: signUp.headers
        .getSetCookie()
        .map((cookie) => cookie.split(";")[0])
        .join("; "),
    });
  });

  it("stores users with UUIDs and our profile fields, and database sessions", async () => {
    const context = await auth.$context;
    await context.internalAdapter.updateUser(userId, { username: "ada", pronouns: "they/them", bio: "Hi" });

    const [row] = await db.select().from(schema.user).where(eq(schema.user.id, userId));
    expect(row).toMatchObject({ username: "ada", pronouns: "they/them", bio: "Hi" });
    expect(userId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect((await auth.api.getSession({ headers }))?.user.id).toBe(userId);
  });

  const createOrganization = (slug: string) =>
    auth.api.createOrganization({ body: { name: slug, slug, userId, bio: "Bio", socials: { x: "handle" }, countryCode: "DE", secondaryCountryCode: "AT" } });

  it("creates an organization with a given ID", async () => {
    givenId = "4711";
    const created = await createOrganization("imported");
    givenId = undefined;

    expect(created?.id).toBe("4711");
    const [row] = await db.select().from(schema.organization).where(eq(schema.organization.id, "4711"));
    expect(row).toMatchObject({ bio: "Bio", socials: { x: "handle" }, countryCode: "DE", secondaryCountryCode: "AT" });
    expect(await db.select().from(schema.member)).toEqual([expect.objectContaining({ organizationId: "4711", userId })]);
  });

  it("numbers new organizations from the sequence", async () => {
    const first = await createOrganization("first");
    const second = await createOrganization("second");

    expect(first?.id).toMatch(/^\d+$/);
    expect(Number(second?.id)).toBe(Number(first?.id) + 1);
  });

  it("stores two-factor secrets", async () => {
    await auth.api.enableTwoFactor({ body: { password: "test-password-1234" }, headers });

    expect(await db.select({ userId: schema.twoFactor.userId }).from(schema.twoFactor)).toEqual([{ userId }]);
  });

  it("stores passkeys", async () => {
    const { adapter } = await auth.$context;
    const data = { userId, publicKey: "key", credentialID: "credential", counter: 0, deviceType: "singleDevice", backedUp: false };

    await adapter.create({ model: "passkey", data });

    expect(await db.select({ credentialID: schema.passkey.credentialID }).from(schema.passkey)).toEqual([{ credentialID: "credential" }]);
  });

  it("stores OAuth clients, not internal by default, and signing keys", async () => {
    await auth.api.adminCreateOAuthClient({ body: { redirect_uris: ["https://app.example.com/callback"] }, headers });
    await auth.api.getJwks();

    expect(await db.select({ internal: schema.oauthClient.internal }).from(schema.oauthClient)).toEqual([{ internal: false }]);
    expect(await db.$count(schema.jwks)).toBe(1);
  });

  it("counts requests for rate limits in the database", async () => {
    await auth.handler(new Request("http://localhost:3000/o-id/get-session", { headers: { "x-forwarded-for": "203.0.113.1" } }));

    expect(await db.$count(schema.rateLimit)).toBe(1);
  });
});

describe("local-only commands", () => {
  it("refuse a database on another host", () => {
    expect(() => assertLocalDatabase("postgres://user@db.example.com/osthelia_id")).toThrow();
    expect(() => assertLocalDatabase(testUrl)).not.toThrow();
  });
});
