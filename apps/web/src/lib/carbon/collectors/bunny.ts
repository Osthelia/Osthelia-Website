import { completeSlots, DAY_MS, isoDay, startOfDay } from "../time";
import { fetchOk, type Collector, type UsageRecord } from "../types";

/** CDN traffic from the bunny.net statistics, one day at a time. */

const FIRST_RUN_DAYS = 31;
const MAX_DAYS_PER_RUN = 31;
// Recent days are read again, their statistics may still be incomplete.
const REREAD_DAYS = 3;

export const bunnyCollector: Collector = {
  name: "bunny-cdn",
  isConfigured: () => !!process.env.BUNNY_API_KEY,
  async collect(coveredUntil, now) {
    const today = startOfDay(now).getTime();
    const from = new Date(coveredUntil ? Math.min(coveredUntil.getTime(), today - REREAD_DAYS * DAY_MS) : today - FIRST_RUN_DAYS * DAY_MS);
    const days = completeSlots(from, now, DAY_MS, MAX_DAYS_PER_RUN);
    const records: UsageRecord[] = [];
    for (const day of days) {
      // Both bounds are rounded to whole days by the API.
      const query = new URLSearchParams({ dateFrom: isoDay(day), dateTo: isoDay(day) });
      const response = await fetchOk(`https://api.bunny.net/statistics?${query}`, { headers: { AccessKey: process.env.BUNNY_API_KEY! } });
      const { TotalBandwidthUsed: bytes } = (await response.json()) as { TotalBandwidthUsed?: unknown };
      if (typeof bytes !== "number") throw new Error(`bunny.net answered without TotalBandwidthUsed for ${isoDay(day)}`);
      records.push({ source: "bunny", metric: "network_gb", resourceKey: "cdn", label: "CDN", periodStart: day, quantity: bytes / 1e9 });
    }
    return { records, coveredUntil: days.length ? new Date(days.at(-1)!.getTime() + DAY_MS) : from };
  },
};
