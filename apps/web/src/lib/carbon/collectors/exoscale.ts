import { createHmac } from "node:crypto";
import { completeSlots, DAY_MS, isoDay, startOfDay } from "../time";
import { fetchOk, type Collector, type UsageRecord } from "../types";

/** Exoscale computes the impact itself, read day by day from its environmental impact report. */

const FIRST_RUN_DAYS = 31;
const MAX_DAYS_PER_RUN = 31;
// Recent days are read again, their report may still be incomplete.
const REREAD_DAYS = 3;
const PATH = "/v2/environmental-impact/report";

/** EXO2-HMAC-SHA256 signature of a GET request: request line, body, query values, headers and expiry, one per line. */
export function exoscaleAuthorization(key: string, secret: string, path: string, query: [string, string][], expires: number): string {
  const message = [`GET ${path}`, "", query.map(([, value]) => value).join(""), "", String(expires)].join("\n");
  const signature = createHmac("sha256", secret).update(message, "utf8").digest("base64");
  return `EXO2-HMAC-SHA256 credential=${key},signed-query-args=${query.map(([name]) => name).join(";")},expires=${expires},signature=${signature}`;
}

/** Hours of every instance listed in the report, wherever it sits in the tree of zones and categories. */
export function instanceHours(node: unknown, underInstance = false): number {
  if (!node || typeof node !== "object") return 0;
  const usage = (node as { usage?: { unit?: unknown; value?: unknown } }).usage;
  if (underInstance && usage?.unit === "hours" && typeof usage.value === "number") return usage.value;
  return Object.entries(node).reduce((total, [key, child]) => total + instanceHours(child, underInstance || key === "instance"), 0);
}

export const exoscaleCollector: Collector = {
  name: "exoscale-report",
  isConfigured: () => !!(process.env.EXOSCALE_API_KEY && process.env.EXOSCALE_API_SECRET),
  async collect(coveredUntil, now) {
    const host = process.env.EXOSCALE_API_URL || "https://api-ch-gva-2.exoscale.com";
    const today = startOfDay(now).getTime();
    const from = new Date(coveredUntil ? Math.min(coveredUntil.getTime(), today - REREAD_DAYS * DAY_MS) : today - FIRST_RUN_DAYS * DAY_MS);
    const days = completeSlots(from, now, DAY_MS, MAX_DAYS_PER_RUN);
    const records: UsageRecord[] = [];

    for (const day of days) {
      const query: [string, string][] = [
        ["from", isoDay(day)],
        ["to", isoDay(new Date(day.getTime() + DAY_MS))],
      ];
      const expires = Math.floor(Date.now() / 1000) + 300;
      const authorization = exoscaleAuthorization(process.env.EXOSCALE_API_KEY!, process.env.EXOSCALE_API_SECRET!, PATH, query, expires);
      const response = await fetchOk(`${host}${PATH}?${new URLSearchParams(query)}`, { headers: { Authorization: authorization } });
      // No report for that day yet, a later run reads it again.
      if (response.status === 204) continue;
      const report = (await response.json()) as { impact?: { GWP?: { unit: string; value: number } }; zones?: unknown };
      const gwp = report.impact?.GWP;
      // An unexpected shape or unit must fail loudly, not be stored as zero or off by a factor.
      if (!gwp || typeof gwp.value !== "number" || gwp.unit !== "kg CO2 eq") throw new Error(`Exoscale report of ${isoDay(day)} has no GWP in kg CO2 eq`);
      records.push({ source: "exoscale", metric: "co2_g", resourceKey: "organization", label: "Exoscale", periodStart: day, quantity: gwp.value * 1000 });
      const hours = instanceHours(report.zones);
      if (hours > 0)
        records.push({ source: "exoscale", metric: "instance_hour", resourceKey: "organization", label: "Exoscale", periodStart: day, quantity: hours });
    }

    return { records, coveredUntil: days.length ? new Date(days.at(-1)!.getTime() + DAY_MS) : from };
  },
};
