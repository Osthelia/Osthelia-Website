import { timingSafeEqual } from "node:crypto";
import { type ApiError, ErrorCode } from "@osthelia/id-contract";
import type { Context } from "hono";
import type { Db } from "../db/index.ts";
import { jobs, runJobsForCron } from "./jobs.ts";

const error = (code: ErrorCode, message: string): ApiError => ({ code, message });

function isAuthorized(header: string | undefined, secret: string) {
  const presented = Buffer.from(header ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}

/**
 * Called by a Kubernetes CronJob once per cron expression: `POST /internal/cron?cron=<expression>` with
 * `Authorization: Bearer <CRON_SECRET>`. Without a secret configured, every call is refused.
 */
export const cronRoute = (db: Db, secret: string | undefined) => async (c: Context) => {
  if (!secret || !isAuthorized(c.req.header("authorization"), secret)) {
    return c.json(error(ErrorCode.UNAUTHORIZED, "Unauthorized"), 401);
  }

  const cron = c.req.query("cron");
  if (!cron || !jobs.some((job) => job.cron === cron)) {
    return c.json(error(ErrorCode.VALIDATION_ERROR, "Unknown cron expression"), 400);
  }

  const failed = await runJobsForCron(db, cron);
  if (failed.length > 0) return c.json(error(ErrorCode.INTERNAL_SERVER_ERROR, "A housekeeping job failed"), 500);
  return c.body(null, 204);
};
