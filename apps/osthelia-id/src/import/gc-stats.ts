import { createDecipheriv, randomUUID, scryptSync } from "node:crypto";
import { symmetricEncrypt } from "better-auth/crypto";
import { and, eq, isNull } from "drizzle-orm";
import type pg from "pg";
import { generateUsername } from "../auth/social.ts";
import { usernameProblem, usernameRules } from "../auth/username.ts";
import type { Db } from "../db/index.ts";
import {
  account,
  gcsImport,
  group,
  member,
  organization,
  organizationSite,
  site,
  twoFactor,
  user,
  userGroup,
  userSite,
  userSocial,
} from "../db/schema/index.ts";

/** Domain of the addresses given to accounts without one. `.invalid` is never deliverable. */
export const placeholderDomain = "no-email.invalid";

/** The `site.slug` of GC-Stats. */
export const gcsSiteSlug = "gc-stats";

export const socialProviders = new Set(["discord", "twitch", "twitter"]);
// GC-Stats stores pronouns as the index of its `pronounsOption` labels.
export const pronounLabels = ["She/her", "He/him", "They/them"];
const twoFactorSalt = "gc-stats:two-factor:v1";

interface SourceUser {
  id: string;
  name: string | null;
  username: string | null;
  email: string | null;
  email_verified: Date | null;
  image: string | null;
  password_hash: string | null;
  pronouns: number | null;
  bio: string | null;
  socials: Record<string, unknown>;
  two_factor_secret: string | null;
  two_factor_recovery_codes: string | null;
  two_factor_confirmed_at: Date | null;
  last_login_at: Date | null;
  created_at: Date;
}

interface SourceAccount {
  user_id: string;
  provider: string;
  provider_account_id: string;
  provider_username: string | null;
  access_token: string | null;
  refresh_token: string | null;
  expires_at: number | null;
  scope: string | null;
}

interface SourceOrganization {
  id: string;
  name: string;
  slug: string;
  socials: Record<string, unknown>;
}

interface SourceMember {
  user_id: string;
  organization_id: string;
  is_owner: boolean;
}

interface SourceRole {
  user_id: string;
  name: string;
  /** The game the role was limited to, before roles became the same for every game. */
  game: string | null;
}

export interface Source {
  roles: SourceRole[];
  users: SourceUser[];
  accounts: SourceAccount[];
  organizations: SourceOrganization[];
  members: SourceMember[];
}

/** Reads everything in one snapshot. The transaction is read only. */
export async function readSource(client: pg.Client): Promise<Source> {
  const rows = async <T extends pg.QueryResultRow>(query: string) => (await client.query<T>(query)).rows;
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    return {
      users: await rows<SourceUser>(
        `SELECT id, name, username, email, email_verified, image, password_hash, pronouns, bio, socials, two_factor_secret,
          two_factor_recovery_codes, two_factor_confirmed_at, last_login_at, created_at FROM users ORDER BY created_at, id`,
      ),
      accounts: await rows<SourceAccount>(
        "SELECT user_id, provider, provider_account_id, provider_username, access_token, refresh_token, expires_at, scope FROM accounts",
      ),
      organizations: await rows<SourceOrganization>("SELECT id::text, name, slug, socials FROM organizations ORDER BY organizations.id"),
      // `to_jsonb` reads the game column only while GC-Stats still has it.
      roles: await rows<SourceRole>(
        `SELECT ur.user_id, r.name, to_jsonb(ur)->>'game' AS game FROM user_roles ur JOIN roles r ON r.id = ur.role_id
          WHERE r.scope_type = 'global' AND ur.scope_id IS NULL`,
      ),
      members: await rows<SourceMember>("SELECT user_id, organization_id::text, is_owner FROM organization_access"),
    };
  } finally {
    await client.query("ROLLBACK");
  }
}

/** Reads a value GC-Stats encrypted with its `AUTH_SECRET`. */
export function decryptGcs(payload: string, authSecret: string) {
  const [iv, tag, data] = payload.split(".").map((part) => Buffer.from(part, "base64"));
  if (!iv || !tag || !data) throw new Error("Malformed encrypted payload");
  const decipher = createDecipheriv("aes-256-gcm", scryptSync(authSecret, twoFactorSalt, 32), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export interface Rename {
  userId: string;
  /** Null for accounts that had no username: theirs was made up. */
  previous: string | null;
  username: string;
  /** Null for accounts without an email, which can't be told. */
  email: string | null;
}

export interface Report {
  /** Nothing is written while there is one. */
  problems: string[];
  warnings: string[];
  renames: Rename[];
  alreadyImported: number;
  counts: {
    users: number;
    passwords: number;
    accounts: number;
    twoFactor: number;
    placeholders: number;
    organizations: number;
    members: number;
    groupMembers: number;
  };
}

export interface ImportOptions {
  /** GC-Stats' `AUTH_SECRET`. */
  sourceSecret: string;
  /** Osthelia ID's `BETTER_AUTH_SECRET`. */
  targetSecret: string;
  apply: boolean;
}

/**
 * Whether confirming the address (or resetting the password) after the move keeps the 2FA and linked accounts. Not for
 * a password account that never confirmed its address: anyone could have registered it and added ways back in.
 */
export const countsAsVerified = ({ email, email_verified, password_hash }: SourceUser) => !email?.trim() || email_verified !== null || password_hash === null;

export const httpsUrl = (value: string | null) => (value && URL.parse(value)?.protocol === "https:" ? value : null);
export const entries = (socials: Record<string, unknown>) =>
  Object.entries(socials ?? {}).flatMap(([platform, handle]) => (typeof handle === "string" && handle.trim() ? [[platform, handle.trim()] as const] : []));

async function buildPlan(db: Db, source: Source, { sourceSecret, targetSecret }: ImportOptions) {
  const report: Report = {
    problems: [],
    warnings: [],
    renames: [],
    alreadyImported: 0,
    counts: { users: 0, passwords: 0, accounts: 0, twoFactor: 0, placeholders: 0, organizations: 0, members: 0, groupMembers: 0 },
  };
  const rows = {
    users: [] as (typeof user.$inferInsert)[],
    accounts: [] as (typeof account.$inferInsert)[],
    socials: [] as (typeof userSocial.$inferInsert)[],
    twoFactors: [] as (typeof twoFactor.$inferInsert)[],
    userSites: [] as (typeof userSite.$inferInsert)[],
    organizations: [] as (typeof organization.$inferInsert)[],
    members: [] as (typeof member.$inferInsert)[],
    organizationSites: [] as (typeof organizationSite.$inferInsert)[],
    imports: [] as (typeof gcsImport.$inferInsert)[],
  };

  const [gcsSite] = await db.select({ id: site.id }).from(site).where(eq(site.slug, gcsSiteSlug));
  if (!gcsSite) report.problems.push(`Osthelia ID has no site with the slug ${gcsSiteSlug}`);

  const existingUsers = await db.select({ id: user.id, email: user.email, username: user.username }).from(user);
  const existingIds = new Set(existingUsers.map(({ id }) => id));
  const existingUsernames = new Map(existingUsers.map(({ id, username }) => [id, username]));
  const records = await db.select({ kind: gcsImport.kind, sourceId: gcsImport.sourceId }).from(gcsImport);
  const importedBefore = new Set(records.map(({ kind, sourceId }) => `${kind}:${sourceId}`));
  const emailOwners = new Map(existingUsers.map(({ id, email }) => [email.toLowerCase(), id]));
  const usernameOwners = new Map(existingUsers.flatMap(({ id, username }) => (username ? [[username.toLowerCase(), id] as const] : [])));
  const linked = await db.select({ providerId: account.providerId, accountId: account.accountId, userId: account.userId }).from(account);
  const identityOwners = new Map(linked.map((row) => [`${row.providerId}:${row.accountId}`, row.userId]));

  /** Records who holds a unique value, and reports a second holder. */
  const claim = (owners: Map<string, string>, key: string, id: string, label: string) => {
    const owner = owners.get(key);
    if (owner && owner !== id) report.problems.push(`${label} of user ${id} is already used by user ${owner}`);
    owners.set(key, id);
  };

  // All reserved up front: a made-up one must not take the name of an account further down.
  const sourceUsernames = new Set(
    source.users.flatMap(({ username }) => (username?.trim() ? [username.trim().padEnd(usernameRules.minUsernameLength, "_").toLowerCase()] : [])),
  );

  const importedIds = new Set<string>();
  for (const from of source.users) {
    const original = from.username?.trim() || null;
    importedIds.add(from.id);
    rows.imports.push({ kind: "user", sourceId: from.id });

    const realEmail = from.email?.trim().toLowerCase() || null;
    const already = existingIds.has(from.id) || importedBefore.has(`user:${from.id}`);
    // Every Osthelia ID account has a username: one is made up as for a social sign-up, and kept on later runs.
    const username =
      original?.padEnd(usernameRules.minUsernameLength, "_") ??
      (already ? existingUsernames.get(from.id) : null) ??
      (await generateUsername(from.name?.trim() || realEmail || "", async (candidate) => usernameOwners.has(candidate) || sourceUsernames.has(candidate)));
    if (username !== original) report.renames.push({ userId: from.id, previous: original, username, email: realEmail });

    if (already) {
      report.alreadyImported++;
      continue;
    }

    const email = realEmail ?? `${from.id}@${placeholderDomain}`;
    if (usernameProblem(username)) report.problems.push(`Username ${JSON.stringify(original)} of user ${from.id} breaks the rules`);
    claim(usernameOwners, username.toLowerCase(), from.id, `Username ${JSON.stringify(username)}`);
    claim(emailOwners, email, from.id, "The email");
    if ((from.bio?.length ?? 0) > 2000) report.problems.push(`The bio of user ${from.id} is longer than 2000 characters`);

    const emailVerified = realEmail !== null && from.email_verified !== null;
    const has2fa = from.two_factor_confirmed_at !== null && from.two_factor_secret !== null;
    rows.users.push({
      id: from.id,
      name: (from.name?.trim() || username).slice(0, 255),
      username: username.toLowerCase(),
      displayUsername: username,
      email,
      emailVerified,
      emailEverVerified: countsAsVerified(from),
      image: httpsUrl(from.image),
      pronouns: from.pronouns === null ? null : (pronounLabels[from.pronouns] ?? null),
      bio: from.bio?.trim() || null,
      twoFactorEnabled: has2fa,
      createdAt: from.created_at,
      updatedAt: from.created_at,
    });
    if (!realEmail) report.counts.placeholders++;
    if (gcsSite) {
      rows.userSites.push({ userId: from.id, siteId: gcsSite.id, firstSeenAt: from.created_at, lastSeenAt: from.last_login_at ?? from.created_at });
    }

    if (from.password_hash) {
      rows.accounts.push({
        id: randomUUID(),
        userId: from.id,
        providerId: "credential",
        accountId: from.id,
        password: from.password_hash,
        createdAt: from.created_at,
        updatedAt: from.created_at,
      });
      report.counts.passwords++;
    }

    for (const [position, [platform, handle]] of entries(from.socials).entries()) {
      if (platform.length > 32 || handle.length > 256) report.problems.push(`A social link of user ${from.id} is too long`);
      rows.socials.push({ userId: from.id, platform, handle, position });
    }

    if (has2fa) {
      try {
        const secret = decryptGcs(from.two_factor_secret!, sourceSecret);
        if (!/^[A-Z2-7]+=*$/i.test(secret)) throw new Error("Not a base32 secret");
        const codes: unknown = from.two_factor_recovery_codes ? JSON.parse(decryptGcs(from.two_factor_recovery_codes, sourceSecret)) : [];
        rows.twoFactors.push({
          id: randomUUID(),
          userId: from.id,
          secret: await symmetricEncrypt({ key: targetSecret, data: `base32:${secret}` }),
          backupCodes: await symmetricEncrypt({ key: targetSecret, data: JSON.stringify(codes) }),
          verified: true,
        });
        report.counts.twoFactor++;
      } catch {
        report.problems.push(`The 2FA secret of user ${from.id} can't be read: check GCS_AUTH_SECRET`);
      }
    }
  }
  report.counts.users = rows.users.length;

  const newIds = new Set(rows.users.map(({ id }) => id));
  const reachable = new Set(rows.accounts.map(({ userId }) => userId));
  for (const from of source.accounts) {
    // Passkeys have a `webauthn` row, and they can't move to another domain.
    if (!newIds.has(from.user_id) || !socialProviders.has(from.provider)) continue;
    claim(identityOwners, `${from.provider}:${from.provider_account_id}`, from.user_id, `The ${from.provider} account`);
    rows.accounts.push({
      id: randomUUID(),
      userId: from.user_id,
      providerId: from.provider,
      accountId: from.provider_account_id,
      providerUsername: from.provider_username,
      // Only Discord's tokens are used, to check server membership. Encrypted as the server stores them.
      ...(from.provider === "discord" && {
        accessToken: from.access_token && (await symmetricEncrypt({ key: targetSecret, data: from.access_token })),
        refreshToken: from.refresh_token && (await symmetricEncrypt({ key: targetSecret, data: from.refresh_token })),
        accessTokenExpiresAt: from.expires_at === null ? null : new Date(from.expires_at * 1000),
        scope: from.scope?.split(" ").join(","),
      }),
      updatedAt: new Date(),
    });
    reachable.add(from.user_id);
    report.counts.accounts++;
  }
  for (const { id, email } of rows.users) {
    if (reachable.has(id)) continue;
    if (email.endsWith(`@${placeholderDomain}`)) report.warnings.push(`User ${id} has no way to sign in: no email, password or linked account`);
    else report.warnings.push(`User ${id} has no password or linked account, and has to reset the password to sign in`);
  }

  const existingOrganizations = await db.select({ id: organization.id, slug: organization.slug, legacyId: organization.legacyId }).from(organization);
  const slugs = new Set(existingOrganizations.map(({ slug }) => slug));
  const slugByNumber = new Map(existingOrganizations.map(({ slug, legacyId }) => [legacyId, slug]));
  // GC-Stats numbers to Osthelia ID's UUIDs.
  const idByNumber = new Map(existingOrganizations.flatMap(({ id, legacyId }) => (legacyId ? [[legacyId, id] as const] : [])));
  const newOrganizations = new Set<string>();
  for (const from of source.organizations) {
    rows.imports.push({ kind: "organization", sourceId: from.id });
    if (importedBefore.has(`organization:${from.id}`)) continue;
    // Organizations made in Osthelia ID have numbers too: only the same slug means the same organization.
    const current = slugByNumber.get(from.id);
    if (current !== undefined) {
      if (current !== from.slug) report.problems.push(`Organization number ${from.id} is already used by ${current}`);
      continue;
    }
    if (slugs.has(from.slug)) report.problems.push(`Organization slug ${from.slug} is already used`);
    const id = randomUUID();
    idByNumber.set(from.id, id);
    newOrganizations.add(from.id);
    const socials = entries(from.socials).map(([platform, handle]) => ({ platform, handle }));
    if (socials.length > 20 || socials.some(({ platform, handle }) => platform.length > 32 || handle.length > 256)) {
      report.problems.push(`The social links of organization ${from.slug} are too many or too long`);
    }
    rows.organizations.push({ id, legacyId: from.id, name: from.name, slug: from.slug, socials, createdAt: new Date() });
    if (gcsSite) rows.organizationSites.push({ organizationId: id, siteId: gcsSite.id });
    if (!source.members.some((row) => row.organization_id === from.id && row.is_owner && importedIds.has(row.user_id))) {
      report.warnings.push(`Organization ${from.slug} has no owner`);
    }
  }
  for (const from of source.members) {
    if (!importedIds.has(from.user_id) || !(newIds.has(from.user_id) || newOrganizations.has(from.organization_id))) continue;
    // Either side may have been deleted since it was imported.
    if (!(newIds.has(from.user_id) || existingIds.has(from.user_id))) continue;
    const organizationId = idByNumber.get(from.organization_id);
    if (!organizationId) continue;
    rows.members.push({
      id: randomUUID(),
      userId: from.user_id,
      organizationId,
      role: from.is_owner ? "owner" : "member",
      createdAt: new Date(),
    });
  }
  report.counts.organizations = rows.organizations.length;
  report.counts.members = rows.members.length;

  // The same slugs as GC-Stats gives its roles (lib/osthelia-roles.ts and its migration).
  const groupSlug = ({ name, game }: SourceRole, everyGame: boolean) => {
    const slug =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .slice(0, 40)
        .replace(/^-+|-+$/g, "") || "role";
    return `${gcsSiteSlug}:${slug}${game && !everyGame ? `-${game}` : ""}`;
  };
  const groupMembers = new Map<string, Set<string>>();
  const unprotected = new Set<string>();
  for (const role of source.roles) {
    // Only new accounts: a membership removed in Osthelia ID stays removed.
    if (!newIds.has(role.user_id)) continue;
    const everyGame = source.roles.some((other) => other.user_id === role.user_id && other.name === role.name && other.game === null);
    const slug = groupSlug(role, everyGame);
    groupMembers.set(slug, (groupMembers.get(slug) ?? new Set()).add(role.user_id));
    const from = source.users.find(({ id }) => id === role.user_id)!;
    // Passkeys aren't copied, so only 2FA counts.
    if (!from.two_factor_confirmed_at) unprotected.add(role.user_id);
  }
  for (const id of unprotected) report.warnings.push(`User ${id} has a role but no 2FA: it has to be turned on`);

  return { report, rows, groupMembers };
}

/**
 * Copies GC-Stats accounts and organizations, keeping their IDs. What was already imported is left as it is, deleted or
 * changed, so it can run again. Without `apply`, only the report is made.
 */
export async function importGcs(db: Db, source: Source, options: ImportOptions): Promise<Report> {
  const { report, rows, groupMembers } = await buildPlan(db, source, options);
  report.counts.groupMembers = [...groupMembers.values()].reduce((total, members) => total + members.size, 0);
  if (!options.apply || report.problems.length) return report;

  await db.transaction(async (tx) => {
    for (const row of rows.users) await tx.insert(user).values(row);
    for (const row of rows.accounts) await tx.insert(account).values(row);
    for (const row of rows.socials) await tx.insert(userSocial).values(row);
    for (const row of rows.twoFactors) await tx.insert(twoFactor).values(row);
    for (const row of rows.userSites) await tx.insert(userSite).values(row);
    for (const row of rows.organizations) await tx.insert(organization).values(row);
    for (const row of rows.organizationSites) await tx.insert(organizationSite).values(row);
    for (const row of rows.members) await tx.insert(member).values(row).onConflictDoNothing();
    for (const [slug, members] of groupMembers) {
      await tx.insert(group).values({ slug }).onConflictDoNothing();
      const [saved] = await tx.select({ id: group.id }).from(group).where(eq(group.slug, slug));
      for (const id of members) await tx.insert(userGroup).values({ userId: id, groupId: saved!.id }).onConflictDoNothing();
    }
    for (const row of rows.imports) await tx.insert(gcsImport).values(row).onConflictDoNothing();
  });
  return report;
}

/** Emails each renamed account once, over any number of runs. Returns the IDs of the users that could not be told. */
export async function notifyRenames(db: Db, renames: Rename[], send: (rename: Rename & { email: string }) => Promise<void>) {
  const waiting = await db
    .select({ id: gcsImport.sourceId })
    .from(gcsImport)
    .innerJoin(user, eq(user.id, gcsImport.sourceId))
    .where(and(eq(gcsImport.kind, "user"), isNull(gcsImport.notifiedAt)));
  const waitingIds = new Set(waiting.map(({ id }) => id));
  const failed: string[] = [];
  for (const { email, ...rename } of renames) {
    if (!email || !waitingIds.has(rename.userId)) continue;
    try {
      await send({ ...rename, email });
      await db
        .update(gcsImport)
        .set({ notifiedAt: new Date() })
        .where(and(eq(gcsImport.kind, "user"), eq(gcsImport.sourceId, rename.userId)));
    } catch (error) {
      console.error(`Could not email user ${rename.userId}:`, error);
      failed.push(rename.userId);
    }
  }
  return failed;
}
