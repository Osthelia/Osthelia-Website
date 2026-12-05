import { asc, count, desc, eq, max, sum } from "drizzle-orm";
import { financeEntries, getDb, positions, sponsors } from "@osthelia/db";
import { toPublicFinanceEntry } from "@/lib/finance";

export async function listPositions() {
  return getDb().select().from(positions).orderBy(asc(positions.position), asc(positions.createdAt));
}

/** Positions shown on the public recruitment page. */
export async function listOpenPositions() {
  return getDb().select().from(positions).where(eq(positions.isOpen, true)).orderBy(asc(positions.position), asc(positions.createdAt));
}

export async function listSponsors() {
  return getDb().select().from(sponsors).orderBy(asc(sponsors.position), asc(sponsors.name));
}

export async function listFinanceEntries() {
  return getDb().select().from(financeEntries).orderBy(asc(financeEntries.date), asc(financeEntries.createdAt));
}

/** Entries exposed on the transparency page and the public API, oldest first. */
export async function listPublicFinanceEntries() {
  return (await listFinanceEntries()).map(toPublicFinanceEntry);
}

export async function getDashboardStats() {
  const db = getDb();
  const [sponsorRows, finance] = await Promise.all([
    db.select({ count: count() }).from(sponsors),
    db
      .select({ type: financeEntries.type, total: sum(financeEntries.amountCents) })
      .from(financeEntries)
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
