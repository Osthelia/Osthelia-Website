import type { Db } from "../db/index.ts";
import { deleteExpired, pruneAccountActivity, pruneWebhookDeliveries } from "./cleanup.ts";

export type HousekeepingJob = { name: string; cron: string; run: (db: Db, now: Date) => Promise<unknown> };

/** Every job runs once a day. Expiry and retention are measured in days, so the exact time doesn't matter. */
export const DAILY = "15 3 * * *";

export const jobs: HousekeepingJob[] = [
  { name: "delete-expired", cron: DAILY, run: deleteExpired },
  { name: "prune-account-activity", cron: DAILY, run: pruneAccountActivity },
  { name: "prune-webhook-deliveries", cron: DAILY, run: pruneWebhookDeliveries },
];

/**
 * Runs the jobs for one cron expression, one after another. A failing job doesn't stop the others.
 * Returns the names of the jobs that failed; an empty list means all succeeded.
 */
export async function runJobsForCron(db: Db, cron: string, now = new Date()): Promise<string[]> {
  const failed: string[] = [];
  for (const job of jobs.filter((candidate) => candidate.cron === cron)) {
    try {
      console.log("[housekeeping:%s] %o", job.name, await job.run(db, now));
    } catch (error) {
      console.error("[housekeeping:%s] failed", job.name, error);
      failed.push(job.name);
    }
  }
  return failed;
}
