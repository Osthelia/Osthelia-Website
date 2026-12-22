import { createDb } from "./index.ts";
import { migrateDb } from "./migrations.ts";

const db = createDb();
await migrateDb(db);
await db.$client.end();
console.log("Migrations applied");
