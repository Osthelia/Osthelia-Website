import type { Context } from "hono";
import { sql } from "drizzle-orm";
import type { Db } from "./db/index.ts";

/** Answers 200 while the database responds. Says nothing about why it doesn't, so it can be public. */
export const healthCheck = (db: Db) => async (c: Context) => {
  try {
    await db.execute(sql`SELECT 1`);
    return c.json({ status: "ok" });
  } catch (cause) {
    console.error("Health check: the database did not respond", cause);
    return c.json({ status: "unavailable" }, 503);
  }
};
