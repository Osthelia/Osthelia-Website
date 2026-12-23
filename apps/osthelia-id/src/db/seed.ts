import { assertLocalDatabase, createDb } from "./index.ts";
import { adminEmail, seed } from "./seed-data.ts";

assertLocalDatabase();
const password = process.env.SEED_ADMIN_PASSWORD;
if (!password) throw new Error("SEED_ADMIN_PASSWORD is not set");

const db = createDb();
await seed(db, password, process.env.SEED_SERVICE_KEY);
await db.$client.end();
console.log(`Seeded two sites and the admin ${adminEmail}`);
