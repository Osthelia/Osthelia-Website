import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema/index.ts";

export function createDb(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL is not set");
  const db = drizzle({ connection: { connectionString: url }, schema });
  // Handle idle connection errors so a database restart does not crash the process.
  db.$client.on("error", (error) => console.error("Database connection lost:", error.message));
  return db;
}

export type Db = ReturnType<typeof createDb>;

/** The `tx` a `db.transaction()` callback receives. */
export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Check the error chain for a Postgres unique violation, optionally by constraint. */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  if (!(error instanceof Error)) return false;
  if ("code" in error && error.code === "23505" && (constraint === undefined || ("constraint" in error && error.constraint === constraint))) return true;
  return isUniqueViolation(error.cause, constraint);
}

/** For commands that may only touch a database on this machine. */
export function assertLocalDatabase(url = process.env.DATABASE_URL) {
  const host = url ? new URL(url).hostname : undefined;
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(host ?? "")) {
    throw new Error("Only allowed against a local development database");
  }
}
