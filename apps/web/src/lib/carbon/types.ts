import type { CarbonMetricValue, CarbonSourceValue } from "@osthelia/db/options";
import { HttpError } from "./errors";

export type UsageRecord = {
  source: CarbonSourceValue;
  metric: CarbonMetricValue;
  resourceKey: string;
  label: string;
  periodStart: Date;
  quantity: number;
  /** Added to what the hour already holds instead of replacing it, for figures measured as a difference. */
  accumulate?: boolean;
};

/** `previous` is the reading the gain was computed from. */
export type Counter = { name: string; value: number; previous?: number };
export type Collected = { records: UsageRecord[]; coveredUntil: Date; counters?: Counter[] };

export type Collector = {
  name: string;
  /** False when its settings are absent, it is then skipped. */
  isConfigured: () => boolean;
  /** `coveredUntil` is where the previous successful run stopped, null on the first one. */
  collect: (coveredUntil: Date | null, now: Date, counters: Map<string, number>) => Promise<Collected>;
};

export async function fetchOk(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(30_000) });
  // The query string is left out of the message.
  if (!response.ok) throw new HttpError(`${init?.method ?? "GET"} ${url.split("?")[0]} answered ${response.status}`, response.status);
  return response;
}
