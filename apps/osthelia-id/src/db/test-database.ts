import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { sql } from "drizzle-orm";
import { createDb, type Db } from "./index.ts";
import { migrateDb } from "./migrations.ts";
import { account, user } from "./schema/index.ts";

/** A new, migrated database on the server from `compose.yaml`, for one test file. */
export async function createTestDatabase() {
  const serverUrl = process.env.DATABASE_URL ?? "postgres://osthelia:osthelia@127.0.0.1:5435/osthelia_id";
  const name = `test_${randomUUID().replaceAll("-", "")}`;
  const url = Object.assign(new URL(serverUrl), { pathname: `/${name}` }).href;

  const server = createDb(serverUrl);
  await server.execute(sql.raw(`CREATE DATABASE ${name}`));
  const db = createDb(url);
  await migrateDb(db);

  const drop = async () => {
    await db.$client.end();
    // `end()` resolves once every client has been told to close, not once Postgres has let go of them. Dropping
    // with FORCE in that window terminates a closing connection, and its client throws an unhandled 57P01 error.
    for (let attempt = 0; attempt < 100; attempt++) {
      const { rows } = await server.execute<{ open: number }>(sql`SELECT count(*)::int AS open FROM pg_stat_activity WHERE datname = ${name}`);
      if (rows[0]?.open === 0) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    // FORCE only matters for a connection that is still open after 5 seconds, which would be a leak in the test.
    await server.execute(sql.raw(`DROP DATABASE ${name} WITH (FORCE)`));
    await server.$client.end();
  };
  return { db, url, drop };
}

export async function createCredentialUser(db: Db, password: string) {
  const id = randomUUID();
  const email = `${id}@example.test`;
  await db.insert(user).values({ id, email, name: "Test", emailVerified: true });
  await db.insert(account).values({ id: randomUUID(), userId: id, providerId: "credential", accountId: id, password: await hashPassword(password) });
  return { id, email };
}
