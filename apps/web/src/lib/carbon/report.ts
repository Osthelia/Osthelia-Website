import type { CarbonCategoryValue, CarbonMetricValue, CarbonSourceValue } from "@osthelia/db/options";
import { DAY_MS, isoDay } from "./time";

/** Quantity a factor is expressed for, so the figures stay readable (grams per million tokens, per 1000 GB hours). */
export const METRIC_UNITS: Record<CarbonMetricValue, number> = {
  vcpu_hour: 1,
  ram_gb_hour: 1,
  storage_gb_hour: 1000,
  llm_input_token: 1_000_000,
  llm_cached_token: 1_000_000,
  llm_output_token: 1_000_000,
  co2_g: 1,
  instance_hour: 1,
  load_balancer_hour: 1,
  network_gb: 1,
  drive_gb_hour: 1000,
};

/** Shown to readers but never converted: the same hours are already counted as vCPU and RAM. */
export const INFO_METRICS: CarbonMetricValue[] = ["instance_hour"];

export type DailyUsage = {
  day: string;
  source: CarbonSourceValue;
  metric: CarbonMetricValue;
  quantity: number;
  /** Only set on invoice figures, the other metrics name their own kind of use. */
  category?: CarbonCategoryValue;
};
export type Factor = { source: CarbonSourceValue | null; metric: CarbonMetricValue; grams: number; validFrom: string };

export type ReportRow = {
  /** "YYYY-MM", UTC. */
  month: string;
  source: CarbonSourceValue;
  grams: number;
  /** Part of `grams` computed by the provider itself, the rest is our estimate. */
  providerGrams: number;
};

export type MissingFactor = { source: CarbonSourceValue; metric: CarbonMetricValue };

/** The latest factor in force that day, the one of the source winning over the generic one. */
export function findFactor(factors: Factor[], source: CarbonSourceValue, metric: CarbonMetricValue, day: string): Factor | undefined {
  const inForce = factors.filter((f) => f.metric === metric && f.validFrom <= day).sort((a, b) => b.validFrom.localeCompare(a.validFrom));
  return inForce.find((f) => f.source === source) ?? inForce.find((f) => f.source === null);
}

/** Null when the quantity needs a factor and none is in force. */
export function toGrams({ day, source, metric, quantity }: DailyUsage, factors: Factor[]): number | null {
  if (metric === "co2_g") return quantity;
  const factor = findFactor(factors, source, metric, day);
  return factor ? (quantity / METRIC_UNITS[metric]) * factor.grams : null;
}

export function buildReport(usage: DailyUsage[], factors: Factor[]): { rows: ReportRow[]; missing: MissingFactor[] } {
  const rows = new Map<string, ReportRow>();
  const missing = new Map<string, MissingFactor>();

  for (const entry of usage) {
    const { day, source, metric } = entry;
    if (INFO_METRICS.includes(metric)) continue;
    const grams = toGrams(entry, factors);
    if (grams === null) {
      missing.set(`${source}/${metric}`, { source, metric });
      continue;
    }
    const month = day.slice(0, 7);
    const row = rows.get(`${month}/${source}`) ?? { month, source, grams: 0, providerGrams: 0 };
    row.grams += grams;
    if (metric === "co2_g") row.providerGrams += grams;
    rows.set(`${month}/${source}`, row);
  }

  return { rows: [...rows.values()], missing: [...missing.values()] };
}

export type InvoiceFigure = { source: CarbonSourceValue; category?: CarbonCategoryValue; periodFrom: string; periodTo: string; kilograms: number };

/** Invoiced days up to today, an invoice can cover days not emitted yet. */
export const invoicedUsage = (invoices: InvoiceFigure[], today: string) => invoices.flatMap(spreadInvoice).filter((entry) => entry.day <= today);

/** One provider figure per day of the invoiced period, both ends included. */
export function spreadInvoice({ source, category, periodFrom, periodTo, kilograms }: InvoiceFigure): DailyUsage[] {
  const first = Date.parse(periodFrom);
  const days = Math.round((Date.parse(periodTo) - first) / DAY_MS) + 1;
  return Array.from({ length: days }, (_, index) => ({
    day: isoDay(new Date(first + index * DAY_MS)),
    source,
    metric: "co2_g" as const,
    ...(category ? { category } : {}),
    quantity: (kilograms * 1000) / days,
  }));
}
