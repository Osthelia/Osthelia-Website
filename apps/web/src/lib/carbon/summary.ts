import { CARBON_CATEGORIES, type CarbonCategoryValue, type CarbonMetricValue, type CarbonSourceValue } from "@osthelia/db/options";
import { toGrams, type DailyUsage, type Factor } from "./report";

/** What the public sees: totals per month and provider, never a resource or a service name. */

const MONTHS_SHOWN = 24;

export type Offset = { source: CarbonSourceValue; percent: number; validFrom: string; validTo: string | null };

export function actionStatus({ validFrom, validTo }: { validFrom: string; validTo: string | null }, today: string) {
  if (validFrom > today) return "upcoming";
  return validTo && validTo < today ? "ended" : "active";
}

export const CATEGORIES = CARBON_CATEGORIES;
export type Category = CarbonCategoryValue;

export const USAGE_FIELDS = [
  "instanceHours",
  "vcpuHours",
  "ramGbHours",
  "loadBalancerHours",
  "storageTbMonths",
  "driveTbMonths",
  "networkGb",
  "inputTokens",
  "cachedTokens",
  "outputTokens",
] as const;
export type UsageField = (typeof USAGE_FIELDS)[number];

/** Emissions in kilograms. `net` is what is left of `gross` once the offsets of the provider are deducted. */
export type Totals = Record<UsageField | Category | "gross" | "net" | "compensated", number>;
export type ProviderMonth = Totals & { source: CarbonSourceValue };
export type PublicMonth = { month: string; providers: ProviderMonth[] };
/** Emissions of one provider on one day, what the charts group by week or month. */
export type DayPoint = { day: string; source: CarbonSourceValue; gross: number; net: number };
export type PublicCarbon = { months: PublicMonth[]; days: DayPoint[]; year: string; yearKilograms: number; yearNetKilograms: number; currentMonth: string };

const HOURS_PER_MONTH = 730;

const USAGE_OF: Partial<Record<CarbonMetricValue, [UsageField, number]>> = {
  instance_hour: ["instanceHours", 1],
  vcpu_hour: ["vcpuHours", 1],
  ram_gb_hour: ["ramGbHours", 1],
  storage_gb_hour: ["storageTbMonths", 1 / (1000 * HOURS_PER_MONTH)],
  llm_input_token: ["inputTokens", 1],
  llm_cached_token: ["cachedTokens", 1],
  llm_output_token: ["outputTokens", 1],
  load_balancer_hour: ["loadBalancerHours", 1],
  network_gb: ["networkGb", 1],
  drive_gb_hour: ["driveTbMonths", 1 / (1000 * HOURS_PER_MONTH)],
};

const CATEGORY_OF: Record<CarbonMetricValue, Category> = {
  vcpu_hour: "compute",
  ram_gb_hour: "compute",
  instance_hour: "compute",
  load_balancer_hour: "compute",
  storage_gb_hour: "storage",
  drive_gb_hour: "suite",
  network_gb: "network",
  llm_input_token: "ai",
  llm_cached_token: "ai",
  llm_output_token: "ai",
  co2_g: "reported",
};

const emptyTotals = (): Totals => Object.fromEntries([...USAGE_FIELDS, ...CATEGORIES, "gross", "net", "compensated"].map((key) => [key, 0])) as Totals;

export function addTotals(list: Totals[]): Totals {
  const total = emptyTotals();
  for (const item of list) for (const key of Object.keys(total) as (keyof Totals)[]) total[key] += item[key];
  return total;
}

export function summarize(usage: DailyUsage[], factors: Factor[], offsets: Offset[], today: string): PublicCarbon {
  const months = new Map<string, Map<CarbonSourceValue, ProviderMonth>>();
  const days = new Map<string, DayPoint>();
  for (const entry of usage) {
    const { day, source, metric, quantity } = entry;
    const month = day.slice(0, 7);
    const providers = months.get(month) ?? new Map<CarbonSourceValue, ProviderMonth>();
    const totals = providers.get(source) ?? { source, ...emptyTotals() };
    providers.set(source, totals);
    months.set(month, providers);

    const used = USAGE_OF[metric];
    if (used) totals[used[0]] += quantity * used[1];
    if (metric === "instance_hour") continue;
    const grams = toGrams(entry, factors);
    if (grams === null) continue;

    const share = offsets
      .filter((o) => o.source === source && o.validFrom <= day && (!o.validTo || o.validTo >= day))
      .reduce((total, o) => total + o.percent / 100, 0);
    const kilograms = grams / 1000;
    totals.gross += kilograms;
    totals[entry.category ?? CATEGORY_OF[metric]] += kilograms;
    totals.compensated += kilograms * share;
    // Offsetting more than was emitted never makes a negative footprint.
    totals.net += kilograms * Math.max(0, 1 - share);
    const point = days.get(`${day}/${source}`) ?? { day, source, gross: 0, net: 0 };
    point.gross += kilograms;
    point.net += kilograms * Math.max(0, 1 - share);
    days.set(`${day}/${source}`, point);
  }

  const sorted = [...months]
    .map(([month, providers]) => ({ month, providers: [...providers.values()].sort((a, b) => b.gross - a.gross) }))
    .sort((a, b) => a.month.localeCompare(b.month));
  const year = today.slice(0, 4);
  const ofYear = addTotals(sorted.filter((m) => m.month.startsWith(year)).flatMap((m) => m.providers));
  const shown = sorted.slice(-MONTHS_SHOWN);
  return {
    days: [...days.values()].filter((point) => point.day >= `${shown[0]?.month}-01`),
    // A month with nothing collected is left out rather than shown as zero.
    months: shown,
    year,
    yearKilograms: ofYear.gross,
    yearNetKilograms: ofYear.net,
    currentMonth: today.slice(0, 7),
  };
}
