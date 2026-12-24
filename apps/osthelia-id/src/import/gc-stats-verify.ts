import bcrypt from "bcryptjs";
import { base32 } from "@better-auth/utils/base32";
import { symmetricDecrypt, verifyPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import { usernameProblem, usernameRules } from "../auth/username.ts";
import type { Db } from "../db/index.ts";
import { account, member, organization, site, twoFactor, user, userSite, userSocial } from "../db/schema/index.ts";
import { countsAsVerified, decryptGcs, entries, gcsSiteSlug, httpsUrl, placeholderDomain, pronounLabels, socialProviders, type Source } from "./gc-stats.ts";

export interface Mismatch {
  userId?: string;
  organizationId?: string;
  field: string;
}

export interface Verification {
  /** No mismatch, and every sample sign-in worked. */
  passed: boolean;
  /** What GC-Stats has that the import copies, and how much of it Osthelia ID holds. */
  counts: Record<string, { gcStats: number; osthelia: number }>;
  mismatches: Mismatch[];
  sampleLogins: { email: string; ok: boolean; detail: string }[];
}

export interface VerifyOptions {
  sourceSecret: string;
  targetSecret: string;
  /** Passwords to try against the imported credentials. Read only: nothing is rehashed. */
  sampleLogins?: { email: string; password: string }[];
}

const json = (value: unknown) => JSON.stringify(value);
const groupBy = <T extends { userId: string }>(rows: T[]) => Map.groupBy(rows, (row) => row.userId);

/**
 * Compares GC-Stats with what Osthelia ID holds after the import, user by user and organization by organization. It
 * reads only: run it after `importGcs` with `apply`, before anyone signs in, so nothing has changed since.
 */
export async function verifyGcs(db: Db, source: Source, { sourceSecret, targetSecret, sampleLogins = [] }: VerifyOptions): Promise<Verification> {
  const mismatches: Mismatch[] = [];
  const users = new Map((await db.select().from(user)).map((row) => [row.id, row]));
  const accounts = groupBy(await db.select().from(account));
  const socials = groupBy(await db.select().from(userSocial).orderBy(userSocial.userId, userSocial.position));
  const secondFactors = new Map((await db.select().from(twoFactor)).map((row) => [row.userId, row]));
  const siteLinks = new Map(
    (await db.select({ link: userSite }).from(userSite).innerJoin(site, eq(site.id, userSite.siteId)).where(eq(site.slug, gcsSiteSlug))).map(({ link }) => [
      link.userId,
      link,
    ]),
  );

  const imported = source.users;
  const sourceAccounts = Map.groupBy(source.accounts, ({ user_id }) => user_id);
  for (const from of imported) {
    const at = { userId: from.id };
    const found = users.get(from.id);
    if (!found) {
      mismatches.push({ ...at, field: "missing" });
      continue;
    }
    const expect = (field: string, ok: boolean) => ok || mismatches.push({ ...at, field });
    const realEmail = from.email?.trim().toLowerCase() || null;
    // An account without a username got a made-up one: any that follows the rules.
    const original = from.username?.trim();
    const username = original ? original.padEnd(usernameRules.minUsernameLength, "_") : (found.displayUsername ?? "");
    const has2fa = from.two_factor_confirmed_at !== null && from.two_factor_secret !== null;

    expect("email", found.email === (realEmail ?? `${from.id}@${placeholderDomain}`));
    expect("emailVerified", found.emailVerified === (realEmail !== null && from.email_verified !== null));
    expect("emailEverVerified", found.emailEverVerified === countsAsVerified(from));
    expect("name", found.name === (from.name?.trim() || username).slice(0, 255));
    expect("username", !usernameProblem(username) && found.username === username.toLowerCase() && found.displayUsername === username);
    expect("image", found.image === httpsUrl(from.image));
    expect("pronouns", found.pronouns === (from.pronouns === null ? null : (pronounLabels[from.pronouns] ?? null)));
    expect("bio", found.bio === (from.bio?.trim() || null));
    expect("createdAt", found.createdAt.getTime() === from.created_at.getTime());
    expect("twoFactorEnabled", found.twoFactorEnabled === has2fa);
    const link = siteLinks.get(from.id);
    // Visits after the import only move the last visit forward.
    expect("gcStatsSite", !!link && link.firstSeenAt.getTime() === from.created_at.getTime() && link.lastSeenAt >= (from.last_login_at ?? from.created_at));

    const own = accounts.get(from.id) ?? [];
    const credentials = own.filter(({ providerId }) => providerId === "credential");
    expect("password", from.password_hash === null ? credentials.length === 0 : credentials.length === 1 && credentials[0]!.password === from.password_hash);
    const identities = (rows: { provider: string; id: string; name: string | null }[]) =>
      json(rows.map((row) => `${row.provider}:${row.id}:${row.name ?? ""}`).sort());
    expect(
      "linkedAccounts",
      identities(
        (sourceAccounts.get(from.id) ?? [])
          .filter(({ provider }) => socialProviders.has(provider))
          .map((row) => ({ provider: row.provider, id: row.provider_account_id, name: row.provider_username })),
      ) ===
        identities(
          own
            .filter(({ providerId }) => socialProviders.has(providerId))
            .map((row) => ({ provider: row.providerId, id: row.accountId, name: row.providerUsername })),
        ),
    );
    expect("socials", json(entries(from.socials)) === json((socials.get(from.id) ?? []).map(({ platform, handle }) => [platform, handle])));

    const stored = secondFactors.get(from.id);
    if (!has2fa) {
      expect("twoFactor", stored === undefined);
      continue;
    }
    try {
      const secret = await symmetricDecrypt({ key: targetSecret, data: stored!.secret });
      // The key the server derives from an imported secret.
      base32.decode(secret.slice("base32:".length).toUpperCase());
      expect("twoFactorSecret", stored!.verified === true && secret === `base32:${decryptGcs(from.two_factor_secret!, sourceSecret)}`);
      const codes = from.two_factor_recovery_codes ? JSON.parse(decryptGcs(from.two_factor_recovery_codes, sourceSecret)) : [];
      expect("twoFactorBackupCodes", (await symmetricDecrypt({ key: targetSecret, data: stored!.backupCodes })) === json(codes));
    } catch {
      mismatches.push({ ...at, field: "twoFactor" });
    }
  }

  const organizations = new Map((await db.select().from(organization)).map((row) => [row.id, row]));
  const members = await db.select().from(member);
  const importedIds = new Set(imported.map(({ id }) => id));
  const memberList = (rows: { userId: string; organizationId: string; role: string }[], id: string) =>
    json(
      rows
        .filter((row) => row.organizationId === id)
        .map((row) => `${row.userId}:${row.role}`)
        .sort(),
    );
  for (const from of source.organizations) {
    const at = { organizationId: from.id };
    const found = organizations.get(from.id);
    if (!found) {
      mismatches.push({ ...at, field: "missing" });
      continue;
    }
    const expect = (field: string, ok: boolean) => ok || mismatches.push({ ...at, field });
    expect("name", found.name === from.name);
    expect("slug", found.slug === from.slug);
    expect("bio", found.bio === from.bio);
    expect("socials", json(found.socials) === json(from.socials));
    expect(
      "countryCode",
      found.countryCode === (from.country_code?.trim() || null) && found.secondaryCountryCode === (from.secondary_country_code?.trim() || null),
    );
    const sourceMembers = source.members
      .filter(({ user_id }) => importedIds.has(user_id))
      .map((row) => ({ userId: row.user_id, organizationId: row.organization_id, role: row.is_owner ? "owner" : "member" }));
    expect("members", memberList(members, from.id) === memberList(sourceMembers, from.id));
  }
  // New organizations must be numbered after the imported ones.
  const highest = source.organizations.reduce((max, { id }) => (BigInt(id) > max ? BigInt(id) : max), 0n);
  if (highest > 0n) {
    const [sequence] = (await db.execute(sql`SELECT last_value::text AS last_value, is_called FROM organization_id_seq`)).rows as {
      last_value: string;
      is_called: boolean;
    }[];
    if (!sequence || BigInt(sequence.last_value) + (sequence.is_called ? 1n : 0n) <= highest) mismatches.push({ field: "organizationSequence" });
  }

  const has = (id: string) => users.has(id);
  const counts: Verification["counts"] = {
    users: { gcStats: imported.length, osthelia: imported.filter(({ id }) => has(id)).length },
    passwords: {
      gcStats: imported.filter(({ password_hash }) => password_hash !== null).length,
      osthelia: imported.filter(({ id }) => accounts.get(id)?.some(({ providerId }) => providerId === "credential")).length,
    },
    linkedAccounts: {
      gcStats: source.accounts.filter((row) => importedIds.has(row.user_id) && socialProviders.has(row.provider)).length,
      osthelia: imported.flatMap(({ id }) => accounts.get(id) ?? []).filter(({ providerId }) => socialProviders.has(providerId)).length,
    },
    twoFactor: {
      gcStats: imported.filter((row) => row.two_factor_confirmed_at !== null && row.two_factor_secret !== null).length,
      osthelia: imported.filter(({ id }) => secondFactors.has(id)).length,
    },
    organizations: { gcStats: source.organizations.length, osthelia: source.organizations.filter(({ id }) => organizations.has(id)).length },
    members: {
      gcStats: source.members.filter(({ user_id }) => importedIds.has(user_id)).length,
      osthelia: members.filter(({ organizationId }) => source.organizations.some(({ id }) => id === organizationId)).length,
    },
  };

  const logins = [];
  for (const { email, password } of sampleLogins) {
    const found = [...users.values()].find((row) => row.email === email.trim().toLowerCase());
    const hash = found && accounts.get(found.id)?.find(({ providerId }) => providerId === "credential")?.password;
    // The server's own check (auth/password.ts), without replacing the bcrypt hash.
    const ok = !!hash && (/^\$2[aby]\$/.test(hash) ? await bcrypt.compare(password, hash) : await verifyPassword({ hash, password }));
    logins.push({ email, ok, detail: !found ? "no such user" : !hash ? "no password" : ok ? "password matches" : "wrong password" });
  }

  return { passed: mismatches.length === 0 && logins.every(({ ok }) => ok), counts, mismatches, sampleLogins: logins };
}
