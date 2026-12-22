import { createHmac } from "node:crypto";
import { isbot } from "isbot";
import { countVisitHashesBefore, deleteVisitHashesBefore, insertVisitHash, saveVisits } from "@/db/carbon";
import { reportError } from "@/lib/monitoring/report-error";
import { isRateLimited } from "@/lib/rate-limit";
import { DAY_MS, isoDay } from "./time";

/** Counts the visitors of this site on the server, without anything in their browser. */

const SERVICE = "osthelia";
const MAX_SEEN = 50_000;
// Browsers counted per address and day, so changing the user agent cannot inflate the figures.
const MAX_PER_ADDRESS = 20;

// Spares a database write for the visitors this process already saved.
const seen = new Set<string>();
let flushedDay = "";

// The proxy appends the address it saw, what comes before it can be forged.
const addressOf = (headers: Headers) => headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "";

export function toVisitHash(headers: Headers, day: string, key: string) {
  const agent = headers.get("user-agent") ?? "";
  const address = addressOf(headers);
  const hash = createHmac("sha256", key).update(`${day}\n${address}\n${agent}`).digest("hex");
  return { day, hash, bot: !agent || isbot(agent) };
}

/** Off without the ingest token, which also keys the hashes. Never throws. */
export async function recordVisit(headers: Headers, now = new Date()) {
  const key = process.env.CARBON_INGEST_TOKEN;
  if (!key) return;
  const visit = toVisitHash(headers, isoDay(now), key);
  if (seen.has(visit.hash)) return;
  const address = addressOf(headers);
  if (address && isRateLimited(`visit:${address}`, MAX_PER_ADDRESS, DAY_MS)) return;
  try {
    await insertVisitHash(visit);
    if (seen.size >= MAX_SEEN) seen.clear();
    seen.add(visit.hash);
    // Old hashes must go even when the scheduled job is not set up or has stopped.
    if (flushedDay !== visit.day) {
      await flushVisits(now);
      flushedDay = visit.day;
    }
  } catch (error) {
    reportError("[carbon] visit not recorded", error);
  }
}

/** Totals of every full day still kept, then forgets all but the two last ones. Safe to run again. */
export async function flushVisits(now = new Date()) {
  const daysAgo = (count: number) => isoDay(new Date(now.getTime() - count * DAY_MS));
  for (const total of await countVisitHashesBefore(daysAgo(0))) await saveVisits({ service: SERVICE, ...total });
  await deleteVisitHashesBefore(daysAgo(2));
}
