import { like } from "drizzle-orm";
import { carbonInvoices, carbonMilestones, carbonUsage, carbonVisits, financeEntries, getDb } from "@osthelia/db";

/** Made up data to see the finance and ecology pages locally. Running it again replaces only its own rows. */

const host = new URL(process.env.DATABASE_URL ?? "postgres://unset").hostname;
if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1"].includes(host)) {
  console.error("Demo data is for a local database only.");
  process.exit(1);
}

const now = new Date();
const months = Array.from({ length: 12 }, (_, index) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + index, 1)));
const day = (month: Date, date: number) => new Date(Math.min(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), date), now.getTime()));

const usage = months.flatMap((month, index) => {
  const periodStart = day(month, 1);
  const row = (
    source: "infomaniak" | "exoscale" | "ovh" | "hetzner" | "bunny" | "anthropic",
    metric: (typeof carbonUsage.$inferInsert)["metric"],
    quantity: number,
  ) => ({
    source,
    metric,
    quantity: Math.round(quantity),
    resourceKey: "demo-data",
    label: "[demo]",
    periodStart,
  });
  const growth = 1 + index * 0.05;
  return [
    row("infomaniak", "instance_hour", 2000 * growth),
    row("infomaniak", "vcpu_hour", 8000 * growth),
    row("infomaniak", "ram_gb_hour", 16000 * growth),
    row("infomaniak", "storage_gb_hour", 400_000 * growth),
    row("exoscale", "co2_g", 900 + index * 40),
    row("exoscale", "instance_hour", 730),
    row("ovh", "storage_gb_hour", 180_000 * growth),
    row("hetzner", "storage_gb_hour", 260_000 * growth),
    row("anthropic", "llm_input_token", 2_000_000 * growth),
    row("anthropic", "llm_output_token", 900_000 * growth),
    row("infomaniak", "llm_output_token", 1_500_000 * growth),
    row("infomaniak", "load_balancer_hour", 730),
    row("infomaniak", "network_gb", 120 * growth),
    row("infomaniak", "drive_gb_hour", 90_000 * growth),
    row("bunny", "network_gb", 60 * growth),
  ];
});

const ledger = months.flatMap((month, index) => {
  const entry = (date: number, type: "income" | "expense", category: "donation" | "infrastructure" | "software", label: string, amountCents: number) => ({
    date: day(month, date).toISOString().slice(0, 10),
    type,
    category,
    label: `[demo] ${label}`,
    counterpartyName: "[demo]",
    amountCents,
  });
  return [
    entry(3, "income", "donation", "Community donation", 4000 + index * 250),
    entry(8, "expense", "infrastructure", "Public Cloud", 2600 + index * 90),
    ...(index % 3 === 0 ? [entry(15, "expense", "software", "Domain and licences", 1500)] : []),
  ];
});

const visits = months.map((month, index) => ({
  service: "demo-site",
  day: day(month, 1).toISOString().slice(0, 10),
  visits: 3000 + index * index * 120,
  bots: 1200 + index * 90,
}));

await getDb().transaction(async (tx) => {
  await tx.delete(carbonUsage).where(like(carbonUsage.resourceKey, "demo-%"));
  await tx.delete(carbonInvoices).where(like(carbonInvoices.label, "[demo]%"));
  await tx.delete(financeEntries).where(like(financeEntries.label, "[demo]%"));
  await tx.insert(carbonUsage).values(usage);
  await tx.delete(carbonVisits).where(like(carbonVisits.service, "demo-%"));
  await tx.delete(carbonMilestones).where(like(carbonMilestones.titleEn, "[demo]%"));
  await tx.insert(carbonVisits).values(visits);
  await tx
    .insert(carbonMilestones)
    .values({ day: day(months[5]!, 10).toISOString().slice(0, 10), titleFr: "[demo] Lancement de Playora", titleEn: "[demo] Playora launch" });
  await tx.insert(carbonInvoices).values({
    source: "infomaniak",
    category: "suite",
    label: "[demo] kSuite mail and web hosting",
    periodFrom: months[0]!.toISOString().slice(0, 10),
    periodTo: day(months[11]!, 28).toISOString().slice(0, 10),
    kilograms: 3.2,
  });
  await tx.insert(financeEntries).values(ledger);
});

console.log(`Demo data: ${usage.length} carbon records, 1 invoice, ${ledger.length} finance entries.`);
process.exit(0);
