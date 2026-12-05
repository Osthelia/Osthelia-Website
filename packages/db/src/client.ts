import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

// Reused across dev hot reloads, otherwise every reload would open a new pool.
const globalForDb = globalThis as unknown as { pgPool?: Pool };

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  return new Pool({ connectionString, max: 10 });
}

// Lazy, so importing this module never needs the database (build, tests).
function getPool(): Pool {
  globalForDb.pgPool ??= createPool();
  return globalForDb.pgPool;
}

let instance: ReturnType<typeof createDb> | undefined;

function createDb() {
  return drizzle(getPool(), { schema });
}

export function getDb() {
  instance ??= createDb();
  return instance;
}

export { schema };
