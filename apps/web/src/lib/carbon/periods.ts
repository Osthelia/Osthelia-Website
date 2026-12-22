import type { CarbonSourceValue } from "@osthelia/db/options";
import type { DayPoint } from "./summary";
import { DAY_MS, isoDay } from "./time";

export type Step = "week" | "month";
export type Range = { from: string; to: string; step: Step };
export type Period = { key: string; gross: number; net: number; sources: Partial<Record<CarbonSourceValue, { gross: number; net: number }>> };

/** Monday of the week, or "YYYY-MM". */
export function periodOf(day: string, step: Step): string {
  if (step === "month") return day.slice(0, 7);
  const time = Date.parse(day);
  return isoDay(new Date(time - ((new Date(time).getUTCDay() + 6) % 7) * DAY_MS));
}

export const inRange = (day: string, { from, to }: Range) => day >= from && day <= to;

/** Days of the range summed per week or month, oldest first. A period cut by the range only holds its selected days. */
export function groupDays(days: DayPoint[], range: Range): Period[] {
  const periods = new Map<string, Period>();
  for (const point of days) {
    if (!inRange(point.day, range)) continue;
    const key = periodOf(point.day, range.step);
    const period = periods.get(key) ?? { key, gross: 0, net: 0, sources: {} };
    const source = (period.sources[point.source] ??= { gross: 0, net: 0 });
    for (const measure of ["gross", "net"] as const) {
      period[measure] += point[measure];
      source[measure] += point[measure];
    }
    periods.set(key, period);
  }
  return [...periods.values()].sort((a, b) => a.key.localeCompare(b.key));
}
