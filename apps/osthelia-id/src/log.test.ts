import { createHash, randomUUID } from "node:crypto";
import { format } from "node:util";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { loadSites } from "./auth/auth.ts";
import type { Db } from "./db/index.ts";
import { site, user } from "./db/schema/index.ts";
import { createTestDatabase } from "./db/test-database.ts";
import { withoutQueryValues } from "./log.ts";

const host = "site.test";
let db: Db;
let drop: () => Promise<void>;
let instance: ReturnType<typeof createApp>;

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  await db.insert(site).values({
    host,
    slug: "site",
    name: "Site",
    homeUrl: `https://${host}`,
    emailFrom: `no-reply@${host}`,
    defaultLocale: "en",
    pageUrls: { verifyEmail: `https://${host}/verify-email` },
  });
  instance = createApp({
    db,
    sites: await loadSites(db),
    centralUrl: new URL("https://auth.osthelia.test"),
    passkeyRpId: "osthelia.test",
    secret: "test-only-secret-0123456789abcdef0123456789",
    trustedProxies: [],
    sendEmail: async () => {},
  });
});
afterAll(() => drop());
afterEach(() => vi.restoreAllMocks());

/** Everything written to the console while `run` runs, as the console would print it. */
async function logged(run: () => Promise<unknown>) {
  const lines: string[] = [];
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void lines.push(format(...args)));
  }
  await run();
  return lines.join("\n");
}

it("keeps the values of a failed query out of a logged error", async () => {
  const email = `taken-${randomUUID()}@example.com`;
  await db.insert(user).values({ id: randomUUID(), name: "First", email });
  const error = await db
    .insert(user)
    .values({ id: randomUUID(), name: "Second", email })
    .then(
      () => undefined,
      (failure: unknown) => failure,
    );

  expect(format(error)).toContain(email);
  const output = format(withoutQueryValues(error));
  expect(output).toContain('Failed query: insert into "user"');
  expect(output).toContain("user_email_unique");
  expect(output).not.toContain(email);
  expect(output).not.toContain("params");
});

it("logs Better Auth's database errors without their parameters", async () => {
  const email = `signed-up-${randomUUID()}@example.com`;
  const userAgent = `agent-${randomUUID()}`;
  const post = (path: string, body: object) =>
    instance.app.request(`https://${host}/o-id/${path}`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { origin: `https://${host}`, "content-type": "application/json", "user-agent": userAgent },
    });
  expect((await post("sign-up/email", { name: "Ada", email, password: "test-password-1234", username: "log_test" })).status).toBe(200);
  await db.execute(sql`CREATE FUNCTION refuse_session() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'session refused'; END $$`);
  await db.execute(sql`CREATE TRIGGER refuse_session BEFORE INSERT ON session FOR EACH ROW EXECUTE FUNCTION refuse_session()`);

  try {
    let status = 0;
    const output = await logged(async () => {
      status = (await post("sign-in/email", { email, password: "test-password-1234" })).status;
    });

    expect(status).toBe(500);
    expect(output).toContain('Failed query: insert into "session"');
    expect(output).toContain("session refused");
    expect(output).not.toContain(userAgent);
    expect(output).not.toContain("params");
  } finally {
    await db.execute(sql`DROP TRIGGER refuse_session ON session`);
    await db.execute(sql`DROP FUNCTION refuse_session`);
  }
});

it("logs unexpected errors of the app's own routes without query parameters", async () => {
  const key = `service-key-${randomUUID()}`;
  await db.execute(sql`ALTER TABLE site RENAME COLUMN service_scopes TO service_scopes_gone`);

  try {
    let response: Response | undefined;
    const output = await logged(async () => {
      response = await instance.internal.request("http://osthelia-id:3000/internal/profiles", {
        method: "POST",
        body: JSON.stringify({ ids: [] }),
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      });
    });

    expect(response?.status).toBe(500);
    expect(await response?.text()).toBe("Internal Server Error");
    expect(output).toContain('Failed query: select "service_scopes" from "site"');
    expect(output).not.toContain(createHash("sha256").update(key).digest("hex"));
    expect(output).not.toContain("params");
  } finally {
    await db.execute(sql`ALTER TABLE site RENAME COLUMN service_scopes_gone TO service_scopes`);
  }
});
