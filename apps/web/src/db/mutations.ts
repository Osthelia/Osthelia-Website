import { eq, max } from "drizzle-orm";
import type { FinanceValue, PositionValue, SponsorValue } from "@/lib/dashboard/validation";
import { slugify } from "@/lib/dashboard/validation";
import { financeEntries, getDb, positions, sponsors } from "@osthelia/db";

/** Postgres unique violation, possibly wrapped by the driver or by Drizzle. */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current; depth++) {
    if (typeof current === "object" && (current as { code?: string }).code === "23505") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

// Sponsors

export async function createSponsor(value: SponsorValue) {
  const db = getDb();
  const [{ last }] = await db
    .select({ last: max(sponsors.position) })
    .from(sponsors)
    .then((rows) => rows as [{ last: number | null }]);
  await db.insert(sponsors).values({ ...value, slug: slugify(value.name), position: (last ?? -1) + 1 });
}

export async function updateSponsor(slug: string, value: SponsorValue): Promise<boolean> {
  const rows = await getDb().update(sponsors).set(value).where(eq(sponsors.slug, slug)).returning({ slug: sponsors.slug });
  return rows.length > 0;
}

export async function deleteSponsor(slug: string): Promise<boolean> {
  const rows = await getDb().delete(sponsors).where(eq(sponsors.slug, slug)).returning({ slug: sponsors.slug });
  return rows.length > 0;
}

// Positions

export async function createPosition(value: PositionValue) {
  const db = getDb();
  const [{ last }] = await db
    .select({ last: max(positions.position) })
    .from(positions)
    .then((rows) => rows as [{ last: number | null }]);
  await db.insert(positions).values({ ...value, position: (last ?? -1) + 1 });
}

export async function updatePosition(id: string, value: PositionValue): Promise<boolean> {
  const rows = await getDb().update(positions).set(value).where(eq(positions.id, id)).returning({ id: positions.id });
  return rows.length > 0;
}

export async function deletePosition(id: string): Promise<boolean> {
  const rows = await getDb().delete(positions).where(eq(positions.id, id)).returning({ id: positions.id });
  return rows.length > 0;
}

// Finance entries

export async function createFinanceEntry(value: FinanceValue) {
  await getDb().insert(financeEntries).values(value);
}

export async function updateFinanceEntry(id: string, value: FinanceValue): Promise<boolean> {
  const rows = await getDb().update(financeEntries).set(value).where(eq(financeEntries.id, id)).returning({ id: financeEntries.id });
  return rows.length > 0;
}

export async function deleteFinanceEntry(id: string): Promise<boolean> {
  const rows = await getDb().delete(financeEntries).where(eq(financeEntries.id, id)).returning({ id: financeEntries.id });
  return rows.length > 0;
}
