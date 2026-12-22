import { financeEntries, getDb } from "@osthelia/db";
import { FINANCE_ENTRIES } from "../src/lib/finance.ts";

const db = getDb();

await db.transaction(async (tx) => {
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

console.log(`Seeded ${FINANCE_ENTRIES.length} finance entries.`);
process.exit(0);
