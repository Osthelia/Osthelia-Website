import { eq, sql } from "drizzle-orm";
import type { FinanceValue, NewsValue, PartyValue, PositionValue, SponsorValue, TeamMemberValue } from "@/lib/dashboard/validation";
import { slugify } from "@/lib/dashboard/validation";
import { pieceYearOf } from "@/lib/finance";
import { financeEntries, getDb, news, parties, pieceCounters, positions, sponsors, teamMembers } from "@osthelia/db";

/** Postgres unique violation, possibly wrapped by the driver or by Drizzle. */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current; depth++) {
    if (typeof current === "object" && (current as { code?: string }).code === "23505") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** Postgres foreign key violation, for example a party that does not exist. */
export function isForeignKeyViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current; depth++) {
    if (typeof current === "object" && (current as { code?: string }).code === "23503") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

// Sponsors

export async function createSponsor(value: SponsorValue) {
  // The next position is computed inside the insert, so two creations cannot read the same maximum.
  await getDb()
    .insert(sponsors)
    .values({ ...value, slug: slugify(value.name), position: sql`(select coalesce(max(${sponsors.position}), -1) + 1 from ${sponsors})` });
}

// The slug is the key and is set at creation, so renaming a sponsor keeps it.
export async function updateSponsor(slug: string, value: SponsorValue): Promise<boolean> {
  const rows = await getDb().update(sponsors).set(value).where(eq(sponsors.slug, slug)).returning({ slug: sponsors.slug });
  return rows.length > 0;
}

export async function setSponsorLogo(slug: string, logo: string | null): Promise<boolean> {
  const rows = await getDb().update(sponsors).set({ logo }).where(eq(sponsors.slug, slug)).returning({ slug: sponsors.slug });
  return rows.length > 0;
}

export async function deleteSponsor(slug: string): Promise<boolean> {
  const rows = await getDb().delete(sponsors).where(eq(sponsors.slug, slug)).returning({ slug: sponsors.slug });
  return rows.length > 0;
}

// News

/** Publishing stamps the date once, later edits and unpublishing keep it. */
export async function createNews(value: NewsValue) {
  await getDb()
    .insert(news)
    .values({ ...value, slug: slugify(value.title), publishedAt: value.status === "published" ? new Date() : null });
}

export async function updateNews(id: string, value: NewsValue): Promise<boolean> {
  const rows = await getDb()
    .update(news)
    .set({ ...value, ...(value.status === "published" ? { publishedAt: sql`coalesce(${news.publishedAt}, now())` } : {}) })
    .where(eq(news.id, id))
    .returning({ id: news.id });
  return rows.length > 0;
}

export async function deleteNews(id: string): Promise<boolean> {
  const rows = await getDb().delete(news).where(eq(news.id, id)).returning({ id: news.id });
  return rows.length > 0;
}

// Positions

export async function createPosition(value: PositionValue) {
  await getDb()
    .insert(positions)
    .values({ ...value, position: sql`(select coalesce(max(${positions.position}), -1) + 1 from ${positions})` });
}

export async function updatePosition(id: string, value: PositionValue): Promise<boolean> {
  const rows = await getDb().update(positions).set(value).where(eq(positions.id, id)).returning({ id: positions.id });
  return rows.length > 0;
}

export async function deletePosition(id: string): Promise<boolean> {
  const rows = await getDb().delete(positions).where(eq(positions.id, id)).returning({ id: positions.id });
  return rows.length > 0;
}

// Team

export async function createTeamMember(value: TeamMemberValue) {
  await getDb().insert(teamMembers).values(value);
}

export async function updateTeamMember({ userId, category, roles }: TeamMemberValue): Promise<boolean> {
  const rows = await getDb().update(teamMembers).set({ category, roles }).where(eq(teamMembers.userId, userId)).returning({ id: teamMembers.userId });
  return rows.length > 0;
}

export async function deleteTeamMember(userId: string): Promise<boolean> {
  const rows = await getDb().delete(teamMembers).where(eq(teamMembers.userId, userId)).returning({ id: teamMembers.userId });
  return rows.length > 0;
}

// Parties

export async function createParty(value: PartyValue) {
  await getDb().insert(parties).values(value);
}

export async function updateParty(id: string, value: PartyValue): Promise<boolean> {
  const rows = await getDb().update(parties).set(value).where(eq(parties.id, id)).returning({ id: parties.id });
  return rows.length > 0;
}

/** Entries keep the party name as a free text name, so the ledger still reads well afterwards. */
export async function deleteParty(id: string): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    const found = await tx.select({ name: parties.name }).from(parties).where(eq(parties.id, id)).limit(1);
    if (!found[0]) return false;
    await tx.update(financeEntries).set({ counterpartyName: found[0].name }).where(eq(financeEntries.partyId, id));
    await tx.delete(parties).where(eq(parties.id, id));
    return true;
  });
}

// Finance entries

/** Stored receipt of an entry. Each field is left untouched when absent. */
export type ReceiptRecord = {
  receiptFileId: string;
  receiptPublicFileId: string;
  receiptName: string;
  receiptMime: string;
  receiptPublicMime: string;
  receiptHash: string;
};

/** Name of the violated constraint, wherever the driver put it. */
export function violatedConstraint(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current; depth++) {
    const name = (current as { constraint?: string }).constraint;
    if (name) return name;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

export async function createFinanceEntry(value: FinanceValue, receipt: ReceiptRecord) {
  const pieceYear = pieceYearOf(value);
  // The counter row is locked by the upsert until commit, so two saves never get the same number.
  await getDb().transaction(async (tx) => {
    const [counter] = await tx
      .insert(pieceCounters)
      .values({ year: pieceYear, lastSeq: 1 })
      .onConflictDoUpdate({ target: pieceCounters.year, set: { lastSeq: sql`${pieceCounters.lastSeq} + 1` } })
      .returning({ lastSeq: pieceCounters.lastSeq });
    if (!counter) throw new Error("Piece counter was not returned");
    await tx.insert(financeEntries).values({ ...value, ...receipt, pieceYear, pieceSeq: counter.lastSeq });
  });
}

export async function updateFinanceEntry(id: string, value: FinanceValue, receipt?: ReceiptRecord): Promise<boolean> {
  const rows = await getDb()
    .update(financeEntries)
    .set({ ...value, ...receipt })
    .where(eq(financeEntries.id, id))
    .returning({ id: financeEntries.id });
  return rows.length > 0;
}

/** Deletes the entry and returns its stored receipt ids so the files can be removed too, null when it does not exist. */
export async function deleteFinanceEntry(id: string) {
  const rows = await getDb()
    .delete(financeEntries)
    .where(eq(financeEntries.id, id))
    .returning({ receiptFileId: financeEntries.receiptFileId, receiptPublicFileId: financeEntries.receiptPublicFileId });
  return rows[0] ?? null;
}
