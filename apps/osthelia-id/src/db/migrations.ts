import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Db } from "./index.ts";

// The same relative path from src/db and from dist/db.
const migrationsFolder = fileURLToPath(new URL("../../migrations", import.meta.url));

export const migrateDb = (db: Db) => migrate(db, { migrationsFolder });

/** Drops everything, including the record of applied migrations. Development only. */
export async function resetDb(db: Db) {
  await db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
  await db.execute(sql`DROP SCHEMA public CASCADE`);
  await db.execute(sql`CREATE SCHEMA public`);
}
