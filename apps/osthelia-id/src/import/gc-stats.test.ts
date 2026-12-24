import { createCipheriv, randomBytes, randomUUID, scryptSync } from "node:crypto";
import bcrypt from "bcryptjs";
import { symmetricDecrypt } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { account, group, member, organization, site, twoFactor, user, userGroup, userSite, userSocial } from "../db/schema/index.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { importGcs, notifyRenames, readSource, type Source } from "./gc-stats.ts";
import { verifyGcs } from "./gc-stats-verify.ts";

const sourceSecret = "gcs-test-secret";
const targetSecret = "local-development-only-0123456789abcdef";

let target: Awaited<ReturnType<typeof createTestDatabase>>;
let gcs: Awaited<ReturnType<typeof createTestDatabase>>;
let source: Source;

const ids = { full: randomUUID(), short: randomUUID(), noEmail: randomUUID(), noName: randomUUID(), takenName: randomUUID() };

function encrypt(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", scryptSync(sourceSecret, "gc-stats:two-factor:v1", 32), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64")).join(".");
}

beforeAll(async () => {
  target = await createTestDatabase();
  // Only the columns the import reads.
  gcs = await createTestDatabase();
  const client = new pg.Client({ connectionString: gcs.url });
  await client.connect();
  await client.query("CREATE SCHEMA gcs");
  await client.query("SET search_path TO gcs");
  await client.query(`
    CREATE TABLE users (id text PRIMARY KEY, name text, username text, email text, email_verified timestamptz, image text,
      password_hash text, pronouns smallint, bio text, socials jsonb NOT NULL DEFAULT '{}', two_factor_secret text,
      two_factor_recovery_codes text, two_factor_confirmed_at timestamptz, last_login_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE accounts (user_id text, provider text, provider_account_id text, provider_username text, access_token text,
      refresh_token text, expires_at integer, scope text);
    CREATE TABLE organizations (id bigint PRIMARY KEY, name text, slug text, bio text, socials jsonb NOT NULL DEFAULT '{}',
      country_code char(3), secondary_country_code char(3));
    CREATE TABLE roles (id bigint PRIMARY KEY, name text, scope_type text);
    CREATE TABLE user_roles (user_id text, role_id bigint, scope_id bigint, game text);
    CREATE TABLE organization_access (user_id text, organization_id bigint, is_owner boolean);
  `);
  await client.query(
    `INSERT INTO users (id, name, username, email, email_verified, password_hash, pronouns, socials, two_factor_secret, two_factor_recovery_codes, two_factor_confirmed_at)
     VALUES ($1, 'Full', 'Full_User', 'Full@Example.test', now(), $2, 2, '{"twitch":"full","discord":""}', $3, $4, now())`,
    [ids.full, await bcrypt.hash("a-long-password", 4), encrypt("JBSWY3DPEHPK3PXP"), encrypt(JSON.stringify(["aaaaa-bbbbb"]))],
  );
  await client.query("INSERT INTO users (id, username, email) VALUES ($1, 'el', 'el@example.test')", [ids.short]);
  await client.query("INSERT INTO users (id, name, username) VALUES ($1, 'No Email', 'no_email')", [ids.noEmail]);
  await client.query("INSERT INTO users (id, email, password_hash) VALUES ($1, 'noname@example.test', $2)", [
    ids.noName,
    await bcrypt.hash("never-confirmed", 4),
  ]);
  // Its name makes the username of the first user, and it is older than that account.
  await client.query("INSERT INTO users (id, name, username, created_at) VALUES ($1, 'Full User', ' ', '2000-01-01')", [ids.takenName]);
  await client.query(
    "INSERT INTO accounts (user_id, provider, provider_account_id, provider_username) VALUES ($1, 'discord', '1', 'full'), ($1, 'webauthn', '2', null), ($2, 'twitter', '3', null)",
    [ids.full, ids.noEmail],
  );
  await client.query("UPDATE accounts SET access_token = 'discord-access', scope = 'identify email guilds' WHERE provider = 'discord'");
  await client.query(`INSERT INTO organizations (id, name, slug, socials) VALUES (14, 'Org', 'org', '{"twitter": "org", "twitch": " "}')`);
  await client.query("INSERT INTO organization_access VALUES ($1, 14, true), ($2, 14, false)", [ids.full, ids.noName]);
  await client.query("INSERT INTO roles VALUES (1, 'LoL Esport Editor', 'global')");
  await client.query("INSERT INTO user_roles VALUES ($1, 1, NULL, 'lol')", [ids.full]);
  source = await readSource(client);
  await client.end();

  await target.db.insert(site).values({
    host: "gc-stats.test",
    slug: "gc-stats",
    name: "GC-Stats",
    homeUrl: "https://gc-stats.test",
    emailFrom: "no-reply@gc-stats.test",
    defaultLocale: "en",
  });
});

afterAll(async () => {
  await target.drop();
  await gcs.drop();
});

const run = (apply: boolean, secret = sourceSecret) => importGcs(target.db, source, { sourceSecret: secret, targetSecret, apply });
const imported = async (id: string) => (await target.db.select().from(user).where(eq(user.id, id)))[0];

describe("GC-Stats import", () => {
  it("writes nothing on a dry run", async () => {
    const report = await run(false);
    expect(report.problems).toEqual([]);
    expect(await target.db.select().from(user)).toEqual([]);
  });

  it("writes nothing when the 2FA secrets can't be read", async () => {
    const report = await run(true, "wrong");
    expect(report.problems).toHaveLength(1);
    expect(await target.db.select().from(user)).toEqual([]);
  });

  it("copies accounts, keeping IDs and verification", async () => {
    const report = await run(true);
    const made = (await imported(ids.takenName))!.username!;
    expect(made).toMatch(/^full_user_[a-z0-9]{6}$/);
    expect(report.renames).toEqual([
      { userId: ids.takenName, previous: null, username: made, email: null },
      { userId: ids.short, previous: "el", username: "el_", email: "el@example.test" },
      { userId: ids.noName, previous: null, username: "noname_example_test", email: "noname@example.test" },
    ]);
    // A password account that never confirmed its address.
    expect(await imported(ids.noName)).toMatchObject({ emailVerified: false, emailEverVerified: false });

    expect(await imported(ids.full)).toMatchObject({
      username: "full_user",
      displayUsername: "Full_User",
      email: "full@example.test",
      emailVerified: true,
      emailEverVerified: true,
      pronouns: "They/them",
      twoFactorEnabled: true,
    });
    expect(await imported(ids.short)).toMatchObject({ name: "el_", emailVerified: false, emailEverVerified: true });
    expect(await imported(ids.noEmail)).toMatchObject({ email: `${ids.noEmail}@no-email.invalid`, emailVerified: false, emailEverVerified: true });
    expect(await imported(ids.noName)).toMatchObject({ name: "noname_example_test", username: "noname_example_test", displayUsername: "noname_example_test" });

    const linked = await target.db.select().from(account).where(eq(account.userId, ids.full));
    expect(linked.map(({ providerId }) => providerId).sort()).toEqual(["credential", "discord"]);
    const discord = linked.find(({ providerId }) => providerId === "discord")!;
    expect(discord.scope).toBe("identify,email,guilds");
    expect(await symmetricDecrypt({ key: targetSecret, data: discord.accessToken! })).toBe("discord-access");
    const [secondFactor] = await target.db.select().from(twoFactor);
    expect(await symmetricDecrypt({ key: targetSecret, data: secondFactor!.secret })).toBe("base32:JBSWY3DPEHPK3PXP");
    expect(await target.db.select().from(userSocial)).toMatchObject([{ platform: "twitch", handle: "full" }]);
    expect(await target.db.select().from(organization)).toMatchObject([{ legacyId: "14", slug: "org", socials: [{ platform: "twitter", handle: "org" }] }]);
    expect(await target.db.select().from(member).orderBy(member.role)).toMatchObject([
      { userId: ids.noName, role: "member" },
      { userId: ids.full, role: "owner" },
    ]);

    expect(await target.db.select({ slug: group.slug }).from(userGroup).innerJoin(group, eq(group.id, userGroup.groupId))).toEqual([
      { slug: "gc-stats:lol-esport-editor-lol" },
    ]);
  });

  it("can run again", async () => {
    const report = await run(true);
    expect(report).toMatchObject({ problems: [], alreadyImported: 5, counts: { users: 0, accounts: 0, organizations: 0 } });
  });

  it("verifies the import against GC-Stats", async () => {
    const verification = await verifyGcs(target.db, source, {
      sourceSecret,
      targetSecret,
      sampleLogins: [
        { email: "Full@Example.test", password: "a-long-password" },
        { email: "el@example.test", password: "anything" },
      ],
    });

    expect(verification.mismatches).toEqual([]);
    expect(verification.counts).toMatchObject({
      users: { gcStats: 5, osthelia: 5 },
      twoFactor: { gcStats: 1, osthelia: 1 },
      members: { gcStats: 2, osthelia: 2 },
    });
    expect(verification.sampleLogins).toEqual([
      { email: "Full@Example.test", ok: true, detail: "password matches" },
      { email: "el@example.test", ok: false, detail: "no password" },
    ]);
    expect(verification.passed).toBe(false);
    // Read only: the bcrypt hash stays.
    const [credential] = await target.db.select().from(account).where(eq(account.providerId, "credential"));
    expect(credential!.password).toMatch(/^\$2[aby]\$/);
  });

  it("reports every difference it finds", async () => {
    await target.db.update(user).set({ bio: "changed", emailEverVerified: false }).where(eq(user.id, ids.full));
    await target.db.delete(userSite).where(eq(userSite.userId, ids.short));
    await target.db.delete(twoFactor);
    await target.db.update(organization).set({ slug: "renamed" }).where(eq(organization.legacyId, "14"));

    const verification = await verifyGcs(target.db, source, { sourceSecret, targetSecret });
    expect(verification.passed).toBe(false);
    expect(verification.mismatches).toEqual([
      { userId: ids.full, field: "emailEverVerified" },
      { userId: ids.full, field: "bio" },
      { userId: ids.full, field: "twoFactor" },
      { userId: ids.short, field: "gcStatsSite" },
      { organizationId: "14", field: "slug" },
    ]);
  });

  it("emails a renamed account once", async () => {
    const { renames } = await run(false);
    const sent: string[] = [];
    const send = async ({ email }: { email: string }) => void sent.push(email);
    expect(await notifyRenames(target.db, renames, send)).toEqual([]);
    await notifyRenames(target.db, renames, send);
    expect(sent).toEqual(["el@example.test", "noname@example.test"]);
  });

  it("doesn't restore what was removed since the import", async () => {
    await target.db.delete(userGroup);
    await target.db.delete(user).where(eq(user.id, ids.noEmail));
    await target.db.delete(organization).where(eq(organization.legacyId, "14"));

    const report = await run(true);
    expect(report).toMatchObject({ problems: [], counts: { users: 0, organizations: 0, members: 0, groupMembers: 0 } });
    expect(await imported(ids.noEmail)).toBeUndefined();
    expect(await target.db.select().from(userGroup)).toEqual([]);
    expect(await target.db.select().from(organization).where(eq(organization.legacyId, "14"))).toEqual([]);
  });

  it("leaves alone an organization of Osthelia ID that has the same number", async () => {
    await target.db.insert(organization).values({ legacyId: "99", name: "Native", slug: "native", createdAt: new Date() });
    const clash = { ...source, organizations: [{ id: "99", name: "Other", slug: "other", socials: {} }] };
    const report = await importGcs(target.db, clash, { sourceSecret, targetSecret, apply: true });
    expect(report.problems).toEqual(["Organization number 99 is already used by native"]);
  });
});
