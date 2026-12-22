import { isoDay } from "./time";

/** Daily totals of one site, real visitors and bots apart. Sending a day again replaces it. */

export type VisitRecord = { service: string; day: string; visits: number; bots: number };
export type VisitErrorKey = "body" | "service" | "day" | "visits" | "bots";

const NAME = /^[\w.:-]{1,80}$/;
const MAX_VISITS = 100_000_000;

export function parseVisits(raw: unknown, now: Date): { ok: true; record: VisitRecord } | { ok: false; errors: Partial<Record<VisitErrorKey, string>> } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errors: { body: "A JSON object is expected" } };
  const { service, day, visits, bots } = raw as Record<string, unknown>;
  const errors: Partial<Record<VisitErrorKey, string>> = {};

  if (typeof service !== "string" || !NAME.test(service)) errors.service = "Expected 1 to 80 letters, digits, or . : _ -";
  const time = typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(day) : NaN;
  if (Number.isNaN(time) || isoDay(new Date(time)) !== day || (day as string) > isoDay(now)) errors.day = "Expected a past or current day as YYYY-MM-DD";
  for (const [key, value] of [
    ["visits", visits],
    ["bots", bots],
  ] as const) {
    if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > MAX_VISITS) errors[key] = `Expected an integer from 0 to ${MAX_VISITS}`;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, record: { service: service as string, day: day as string, visits: visits as number, bots: bots as number } };
}
