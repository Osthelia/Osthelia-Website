import { listCarbonCollectors, listCarbonCounters, saveCarbonRun, StaleCounterError } from "@/db/carbon";
import { reportError } from "@/lib/monitoring/report-error";
import { bucketsCollector } from "./collectors/buckets";
import { bunnyCollector } from "./collectors/bunny";
import { exoscaleCollector } from "./collectors/exoscale";
import { kdriveCollector } from "./collectors/kdrive";
import { toErrorCode } from "./errors";
import { computeCollector, loadBalancerCollector, storageCollector } from "./collectors/openstack";
import type { Collector } from "./types";

export const COLLECTORS: Collector[] = [
  computeCollector,
  storageCollector,
  loadBalancerCollector,
  kdriveCollector,
  exoscaleCollector,
  bunnyCollector,
  bucketsCollector,
];

export type CollectResult = { name: string; ok: boolean; records: number };

/** Runs every configured collector. One failing keeps its position and does not stop the others. */
export async function runCollection(now = new Date()): Promise<CollectResult[]> {
  const states = new Map((await listCarbonCollectors()).map((state) => [state.name, state.coveredUntil]));
  const counters = new Map((await listCarbonCounters()).map((counter) => [counter.name, counter.value]));
  const results: CollectResult[] = [];
  for (const collector of COLLECTORS.filter((c) => c.isConfigured())) {
    const previous = states.get(collector.name) ?? null;
    try {
      const { records, coveredUntil, counters: next } = await collector.collect(previous, now, counters);
      await saveCarbonRun({ name: collector.name, coveredUntil, lastRunAt: now, error: null }, records, next);
      results.push({ name: collector.name, ok: true, records: records.length });
    } catch (error) {
      // The other run saved the figures, this one has nothing to add.
      if (error instanceof StaleCounterError) {
        results.push({ name: collector.name, ok: true, records: 0 });
        continue;
      }
      reportError(`[carbon] ${collector.name} failed`, error);
      await saveCarbonRun({ name: collector.name, coveredUntil: previous, lastRunAt: now, error: toErrorCode(error) }, []);
      results.push({ name: collector.name, ok: false, records: 0 });
    }
  }
  return results;
}
