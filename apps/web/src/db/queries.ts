import { and, asc, count, desc, eq, getTableColumns, lte, max, ne, or, isNull, sum } from "drizzle-orm";
import { financeEntries, getDb, news, parties, positions, sponsors, teamMembers } from "@osthelia/db";
import { ACCOUNT_BALANCE_METHOD } from "@osthelia/db/options";
import { toPublicFinanceEntry } from "@/lib/finance";

export async function listNews() {
  return getDb().select().from(news).orderBy(desc(news.createdAt));
}

/** An article is live once it is published and its date has passed. */
const isLive = () => and(eq(news.status, "published"), lte(news.publishedAt, new Date()));

/** Public articles for the news page, or only the ones featured on the home page. */
export async function listPublicNews({ homeOnly = false, limit }: { homeOnly?: boolean; limit?: number } = {}) {
  const query = getDb()
    .select()
    .from(news)
    .where(and(isLive(), eq(news.visibility, "public"), homeOnly ? eq(news.showOnHome, true) : undefined))
    .orderBy(desc(news.publishedAt));
  return limit ? query.limit(limit) : query;
}

/** Any live article, listed or not, since an unlisted one is reached by its link. */
export async function getLiveNewsBySlug(slug: string) {
  const [row] = await getDb()
    .select()
    .from(news)
    .where(and(isLive(), eq(news.slug, slug)))
    .limit(1);
  return row ?? null;
}

export async function getNewsContent(id: string): Promise<string | null> {
  const [row] = await getDb().select({ content: news.content }).from(news).where(eq(news.id, id)).limit(1);
  return row?.content ?? null;
}

/** Any article, draft or not, for the preview reserved to the dashboard. */
export async function getNewsBySlug(slug: string) {
  const [row] = await getDb().select().from(news).where(eq(news.slug, slug)).limit(1);
  return row ?? null;
}

export async function listPositions() {
  return getDb().select().from(positions).orderBy(asc(positions.position), asc(positions.createdAt));
}

/** Positions shown on the public recruitment page. */
export async function listOpenPositions() {
  return getDb().select().from(positions).where(eq(positions.isOpen, true)).orderBy(asc(positions.position), asc(positions.createdAt));
}

export async function listTeamMembers() {
  return getDb().select().from(teamMembers).orderBy(asc(teamMembers.createdAt));
}

export async function listSponsors() {
  return getDb().select().from(sponsors).orderBy(asc(sponsors.position), asc(sponsors.name));
}

/** Entries with the name of their party, for the dashboard. */
export async function listFinanceEntries() {
  return getDb()
    .select({ ...getTableColumns(financeEntries), partyName: parties.name })
    .from(financeEntries)
    .leftJoin(parties, eq(financeEntries.partyId, parties.id))
    .orderBy(asc(financeEntries.date), asc(financeEntries.createdAt));
}

/** Entries exposed on the transparency page and the public API, oldest first. */
export async function listPublicFinanceEntries() {
  const rows = await getDb()
    .select({
      ...getTableColumns(financeEntries),
      partyKind: parties.kind,
      partyName: parties.name,
      partyFirstName: parties.firstName,
      partyLastName: parties.lastName,
      partyNickname: parties.nickname,
      partyPublic: parties.showNamePublicly,
    })
    .from(financeEntries)
    .leftJoin(parties, eq(financeEntries.partyId, parties.id))
    .orderBy(asc(financeEntries.date), asc(financeEntries.createdAt));
  return rows.map((row) =>
    toPublicFinanceEntry({
      ...row,
      party:
        row.partyKind && row.partyName !== null
          ? {
              kind: row.partyKind,
              name: row.partyName,
              firstName: row.partyFirstName,
              lastName: row.partyLastName,
              nickname: row.partyNickname,
              showNamePublicly: row.partyPublic ?? false,
            }
          : null,
    }),
  );
}

export async function getFinanceEntry(id: string) {
  const rows = await getDb().select().from(financeEntries).where(eq(financeEntries.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function getParty(id: string) {
  const rows = await getDb().select().from(parties).where(eq(parties.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function listParties() {
  return getDb().select().from(parties).orderBy(asc(parties.name));
}

export async function getDashboardStats() {
  const db = getDb();
  const [sponsorRows, finance] = await Promise.all([
    db.select({ count: count() }).from(sponsors),
    db
      .select({ type: financeEntries.type, total: sum(financeEntries.amountCents) })
      .from(financeEntries)
      // Entries paid from a prepaid balance were counted with the top up.
      .where(or(isNull(financeEntries.paymentMethod), ne(financeEntries.paymentMethod, ACCOUNT_BALANCE_METHOD)))
      .groupBy(financeEntries.type),
  ]);
  const totalOf = (type: "income" | "expense") => Number(finance.find((row) => row.type === type)?.total ?? 0);
  const incomeCents = totalOf("income");
  const expenseCents = totalOf("expense");
  return {
    sponsors: sponsorRows[0]?.count ?? 0,
    incomeCents,
    expenseCents,
    balanceCents: incomeCents - expenseCents,
  };
}

export async function listRecentFinanceEntries(limit = 5) {
  return getDb().select().from(financeEntries).orderBy(desc(financeEntries.date), desc(financeEntries.createdAt)).limit(limit);
}

/** Most recent change across the finance entries and the sponsors, null when both are empty. */
export async function getLastUpdate(): Promise<Date | null> {
  const db = getDb();
  const [finance, sponsorRows] = await Promise.all([
    db.select({ at: max(financeEntries.updatedAt) }).from(financeEntries),
    db.select({ at: max(sponsors.updatedAt) }).from(sponsors),
  ]);
  const dates = [finance[0]?.at, sponsorRows[0]?.at].filter((d): d is Date => d instanceof Date);
  return dates.length === 0 ? null : new Date(Math.max(...dates.map((d) => d.getTime())));
}
