import { grantOstheliaAdmin } from "../admin/grant-admin.ts";
import { createDb } from "../db/index.ts";

const [userId] = process.argv.slice(2);
if (!userId) {
  console.error("Usage: grant-osthelia-admin <userId>");
  process.exit(1);
}

const db = createDb();
try {
  const granted = await grantOstheliaAdmin(db, userId);
  console.log(granted ? `${userId} is now an Osthelia admin` : `${userId} already was an Osthelia admin`);
  console.log("The admin API needs a session signed in with two-factor authentication or a passkey.");
} finally {
  await db.$client.end();
}
