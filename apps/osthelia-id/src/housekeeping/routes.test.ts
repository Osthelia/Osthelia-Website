import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import type { AuthConfig } from "../auth/auth.ts";
import { createDb, type Db } from "../db/index.ts";
import { session } from "../db/schema/index.ts";
import { adminId, seed } from "../db/seed-data.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { DAILY } from "./jobs.ts";

const cronSecret = "test-cron-secret-0123456789abcdef";
const now = Date.now();
const hour = 60 * 60 * 1000;

let db: Db;
let drop: () => Promise<void>;
let app: ReturnType<typeof createApp>["app"];
let internal: ReturnType<typeof createApp>["internal"];

const config = (database: Db, secret: string | undefined): AuthConfig => ({
  db: database,
  sites: [],
  centralUrl: new URL("https://auth.osthelia.test"),
  passkeyRpId: "osthelia.test",
  secret: "test-only-secret-0123456789abcdef0123456789",
  cronSecret: secret,
  trustedProxies: ["127.0.0.0/8"],
  sendEmail: async () => {},
});

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  await seed(db, "test-only-password");
  ({ app, internal } = createApp(config(db, cronSecret)));
});

afterAll(() => drop());

const cron = (cronExpr: string, authorization?: string) =>
  internal.request(`http://osthelia-id:3003/internal/cron?cron=${encodeURIComponent(cronExpr)}`, {
    method: "POST",
    headers: authorization === undefined ? {} : { authorization },
  });

describe("GET /health", () => {
  it("answers 200 while the database responds, on the public app, without a key", async () => {
    const response = await app.request("http://auth.osthelia.test/health");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("answers 503 without any detail when the database is unreachable", async () => {
    const unreachable = createDb("postgres://osthelia:osthelia@127.0.0.1:1/osthelia_id");
    const broken = createApp(config(unreachable, cronSecret)).app;

    const response = await broken.request("http://auth.osthelia.test/health");
    await unreachable.$client.end();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "unavailable" });
  });
});

describe("POST /internal/cron", () => {
  it("refuses a call without the bearer secret", async () => {
    expect((await cron(DAILY)).status).toBe(401);
    expect((await cron(DAILY, "Bearer wrong-secret")).status).toBe(401);
  });

  it("refuses every call when no secret is configured", async () => {
    const unconfigured = createApp(config(db, undefined)).internal;
    const response = await unconfigured.request(`http://osthelia-id:3003/internal/cron?cron=${encodeURIComponent(DAILY)}`, {
      method: "POST",
      headers: { authorization: "Bearer " },
    });

    expect(response.status).toBe(401);
  });

  it("refuses an expression no job uses", async () => {
    expect((await cron("*/5 * * * *", `Bearer ${cronSecret}`)).status).toBe(400);
  });

  it("runs the jobs for the expression and answers 204", async () => {
    await db.insert(session).values({ id: "stale", token: "stale-token", userId: adminId, expiresAt: new Date(now - hour) });

    expect((await cron(DAILY, `Bearer ${cronSecret}`)).status).toBe(204);

    expect(await db.select({ id: session.id }).from(session).where(eq(session.id, "stale"))).toEqual([]);
  });

  it("is not on the public app", async () => {
    const response = await app.request("http://auth.osthelia.test/internal/cron?cron=" + encodeURIComponent(DAILY), {
      method: "POST",
      headers: { authorization: `Bearer ${cronSecret}` },
    });

    expect(response.status).toBe(404);
  });
});

describe("GET /metrics", () => {
  it("serves the counters and memory on the internal port", async () => {
    await app.request("http://auth.osthelia.test/health");
    const response = await internal.request("http://osthelia-id:3003/metrics");
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(text).toContain("# TYPE osthelia_http_requests_total counter");
    expect(text).toMatch(/osthelia_http_requests_total [1-9]\d*/);
    expect(text).toContain("osthelia_http_errors_total 0");
    expect(text).toMatch(/osthelia_process_resident_memory_bytes \d+/);
    expect(text).toMatch(/osthelia_process_heap_used_bytes \d+/);
  });

  it("is not on the public app", async () => {
    expect((await app.request("http://auth.osthelia.test/metrics")).status).toBe(404);
  });
});
