import { assertLocalDatabase, createDb } from "./index.ts";
import { migrateDb, resetDb } from "./migrations.ts";

assertLocalDatabase();
const db = createDb();
await resetDb(db);
await migrateDb(db);
await db.$client.end();
console.log("Database reset and migrated");
