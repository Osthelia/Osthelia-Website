import { sql } from "drizzle-orm";
import { financeEntries, getDb, sponsors } from "@osthelia/db";
import { FINANCE_ENTRIES } from "../src/lib/finance.ts";
import { SPONSORS } from "../src/lib/sponsors.ts";

const db = getDb();
const excluded = (column: string) => sql.raw(`excluded."${column}"`);

await db.transaction(async (tx) => {
  if (SPONSORS.length > 0) {
    await tx
      .insert(sponsors)
      .values(SPONSORS.map(({ slug, name, href }, position) => ({ slug, name, href, position })))
      .onConflictDoUpdate({
        target: sponsors.slug,
        set: { name: excluded("name"), href: excluded("href"), position: excluded("position") },
      });
  }

  // Finance entries have no natural key, so the table is replaced as a whole.
  await tx.delete(financeEntries);
  await tx.insert(financeEntries).values(
    FINANCE_ENTRIES.map((entry) => ({
      date: entry.date,
      type: entry.type,
      category: entry.category,
      label: entry.label,
      description: entry.description?.en ?? null,
      amountCents: Math.round(entry.amount * 100),
      sourceUrl: entry.sourceUrl ?? null,
    })),
  );
});

console.log(`Seeded ${SPONSORS.length} sponsors, ${FINANCE_ENTRIES.length} finance entries.`);
process.exit(0);
