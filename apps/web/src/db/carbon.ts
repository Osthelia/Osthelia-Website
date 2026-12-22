import { and, asc, desc, eq, lt, sql, sum } from "drizzle-orm";
import {
  carbonActions,
  carbonCollectors,
  carbonCounters,
  carbonFactors,
  carbonInvoices,
  carbonMilestones,
  carbonUsage,
  carbonVisits,
  visitHashes,
  getDb,
  type CarbonCollectorRow,
} from "@osthelia/db";
import type { LlmUsage } from "@/lib/carbon/llm";
import type { VisitRecord } from "@/lib/carbon/visits";
import type { Counter, UsageRecord } from "@/lib/carbon/types";
import type { CarbonActionValue, CarbonFactorValue, CarbonInvoiceValue, CarbonMilestoneValue } from "@/lib/dashboard/validation";

const usageKey = [carbonUsage.source, carbonUsage.metric, carbonUsage.resourceKey, carbonUsage.periodStart];

export async function listCarbonCollectors() {
  return getDb().select().from(carbonCollectors).orderBy(asc(carbonCollectors.name));
}

export async function listCarbonCounters() {
  return getDb().select().from(carbonCounters);
}

/** Another run moved a counter since it was read, saving would count its gain twice. */
export class StaleCounterError extends Error {}

/** Records, counters and the new position are saved together. */
export async function saveCarbonRun(state: CarbonCollectorRow, records: UsageRecord[], counters: Counter[] = []) {
  await getDb().transaction(async (tx) => {
    for (const accumulate of [false, true]) {
      const list = records.filter((record) => !!record.accumulate === accumulate);
      const quantity = accumulate ? sql`${carbonUsage.quantity} + excluded.quantity` : sql`excluded.quantity`;
      // In chunks, to stay under the parameter limit of Postgres.
      for (let start = 0; start < list.length; start += 1000) {
        await tx
          .insert(carbonUsage)
          .values(list.slice(start, start + 1000))
          .onConflictDoUpdate({ target: usageKey, set: { quantity, label: sql`excluded.label`, updatedAt: new Date() } });
      }
    }
    for (const { name, value, previous } of counters) {
      if (previous === undefined) {
        await tx.insert(carbonCounters).values({ name, value }).onConflictDoUpdate({ target: carbonCounters.name, set: { value } });
        continue;
      }
      const moved = await tx
        .update(carbonCounters)
        .set({ value })
        .where(and(eq(carbonCounters.name, name), eq(carbonCounters.value, previous)))
        .returning({ name: carbonCounters.name });
      if (moved.length === 0) throw new StaleCounterError(`Counter ${name} was moved by another run`);
    }
    await tx.insert(carbonCollectors).values(state).onConflictDoUpdate({ target: carbonCollectors.name, set: state });
  });
}

/** Calls of one hour add up. */
export async function addLlmUsage(records: LlmUsage[]) {
  await getDb()
    .insert(carbonUsage)
    .values(records)
    .onConflictDoUpdate({ target: usageKey, set: { quantity: sql`${carbonUsage.quantity} + excluded.quantity`, updatedAt: new Date() } });
}

/** Quantities summed per UTC day, source and metric. */
export async function listDailyCarbonUsage() {
  const day = sql<string>`to_char(${carbonUsage.periodStart} at time zone 'UTC', 'YYYY-MM-DD')`;
  const rows = await getDb()
    .select({ day, source: carbonUsage.source, metric: carbonUsage.metric, quantity: sum(carbonUsage.quantity).mapWith(Number) })
    .from(carbonUsage)
    .groupBy(day, carbonUsage.source, carbonUsage.metric);
  return rows.map((row) => ({ ...row, quantity: row.quantity ?? 0 }));
}

export async function listCarbonFactors() {
  return getDb().select().from(carbonFactors).orderBy(asc(carbonFactors.metric), desc(carbonFactors.validFrom));
}

export async function createCarbonFactor(value: CarbonFactorValue) {
  await getDb().insert(carbonFactors).values(value);
}

export async function updateCarbonFactor(id: string, value: CarbonFactorValue): Promise<boolean> {
  const rows = await getDb().update(carbonFactors).set(value).where(eq(carbonFactors.id, id)).returning({ id: carbonFactors.id });
  return rows.length > 0;
}

export async function deleteCarbonFactor(id: string): Promise<boolean> {
  const rows = await getDb().delete(carbonFactors).where(eq(carbonFactors.id, id)).returning({ id: carbonFactors.id });
  return rows.length > 0;
}

export async function listCarbonInvoices() {
  return getDb().select().from(carbonInvoices).orderBy(desc(carbonInvoices.periodFrom));
}

export async function createCarbonInvoice(value: CarbonInvoiceValue) {
  await getDb().insert(carbonInvoices).values(value);
}

export async function updateCarbonInvoice(id: string, value: CarbonInvoiceValue): Promise<boolean> {
  const rows = await getDb().update(carbonInvoices).set(value).where(eq(carbonInvoices.id, id)).returning({ id: carbonInvoices.id });
  return rows.length > 0;
}

export async function deleteCarbonInvoice(id: string): Promise<boolean> {
  const rows = await getDb().delete(carbonInvoices).where(eq(carbonInvoices.id, id)).returning({ id: carbonInvoices.id });
  return rows.length > 0;
}

export async function listCarbonActions() {
  return getDb().select().from(carbonActions).orderBy(asc(carbonActions.source), desc(carbonActions.validFrom));
}

export async function createCarbonAction(value: CarbonActionValue) {
  await getDb().insert(carbonActions).values(value);
}

export async function updateCarbonAction(id: string, value: CarbonActionValue): Promise<boolean> {
  const rows = await getDb().update(carbonActions).set(value).where(eq(carbonActions.id, id)).returning({ id: carbonActions.id });
  return rows.length > 0;
}

export async function deleteCarbonAction(id: string): Promise<boolean> {
  const rows = await getDb().delete(carbonActions).where(eq(carbonActions.id, id)).returning({ id: carbonActions.id });
  return rows.length > 0;
}

export async function saveVisits(record: VisitRecord) {
  await getDb()
    .insert(carbonVisits)
    .values(record)
    .onConflictDoUpdate({ target: [carbonVisits.service, carbonVisits.day], set: { visits: record.visits, bots: record.bots, updatedAt: new Date() } });
}

/** Visits of all our sites, summed per day. */
export async function listDailyVisits() {
  return getDb()
    .select({ day: carbonVisits.day, visits: sum(carbonVisits.visits).mapWith(Number), bots: sum(carbonVisits.bots).mapWith(Number) })
    .from(carbonVisits)
    .groupBy(carbonVisits.day);
}

export async function listCarbonMilestones() {
  return getDb().select().from(carbonMilestones).orderBy(asc(carbonMilestones.day));
}

export async function createCarbonMilestone(value: CarbonMilestoneValue) {
  await getDb().insert(carbonMilestones).values(value);
}

export async function updateCarbonMilestone(id: string, value: CarbonMilestoneValue): Promise<boolean> {
  const rows = await getDb().update(carbonMilestones).set(value).where(eq(carbonMilestones.id, id)).returning({ id: carbonMilestones.id });
  return rows.length > 0;
}

export async function deleteCarbonMilestone(id: string): Promise<boolean> {
  const rows = await getDb().delete(carbonMilestones).where(eq(carbonMilestones.id, id)).returning({ id: carbonMilestones.id });
  return rows.length > 0;
}

export async function insertVisitHash(row: typeof visitHashes.$inferInsert) {
  await getDb().insert(visitHashes).values(row).onConflictDoNothing();
}

export async function countVisitHashesBefore(day: string) {
  return getDb()
    .select({
      day: visitHashes.day,
      visits: sql`count(*) filter (where not ${visitHashes.bot})`.mapWith(Number),
      bots: sql`count(*) filter (where ${visitHashes.bot})`.mapWith(Number),
    })
    .from(visitHashes)
    .where(lt(visitHashes.day, day))
    .groupBy(visitHashes.day);
}

export async function deleteVisitHashesBefore(day: string) {
  await getDb().delete(visitHashes).where(lt(visitHashes.day, day));
}
