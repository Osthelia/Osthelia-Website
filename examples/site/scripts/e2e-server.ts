// Starts the server for the end-to-end tests on its own database: creates the database if needed, resets it, applies the
// migrations, seeds the sites and runs the server from this checkout. Everything the server prints, including the emails
// it would send, goes to the log file the tests read. Stop it with a signal.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname, join } from "node:path";
import pg from "pg";

const root = join(import.meta.dirname, "../../..");
const databaseUrl = process.env.E2E_DATABASE_URL ?? "postgres://osthelia:osthelia@127.0.0.1:5435/osthelia_e2e";
const port = process.env.E2E_SERVER_PORT ?? "3100";
// The service key the example site calls the internal API with. The sites are seeded without one.
const serviceKey = process.env.E2E_SERVICE_KEY ?? "e2e-service-key-only-for-the-example-site";
const logFile = process.env.E2E_SERVER_LOG ?? join(root, "examples/site/.e2e/server.log");

const env = {
  ...process.env,
  DATABASE_URL: databaseUrl,
  PORT: port,
  INTERNAL_PORT: String(Number(port) + 3),
  // Browsers refuse passkeys for the bare `localhost` (a public suffix), so the passkey domain is the example site's host:
  // the central host is below it, and the site's own host is the domain itself.
  CENTRAL_URL: `http://auth.osthelia.localhost:${port}`,
  PASSKEY_RP_ID: "osthelia.localhost",
  BETTER_AUTH_SECRET: "end-to-end-tests-only-0123456789abcdef",
  SEED_ADMIN_PASSWORD: "end-to-end-tests-only",
};
// Emails are only printed (the log) while no Resend key is set.
delete env.RESEND_API_KEY;
delete env.NODE_ENV;

// The database next to the one from compose.yaml, so development data stays untouched.
const target = new URL(databaseUrl);
const name = target.pathname.slice(1);
const admin = new pg.Client({ connectionString: Object.assign(new URL(databaseUrl), { pathname: "/postgres" }).href });
await admin.connect();
const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
if (!rowCount) await admin.query(`CREATE DATABASE "${name.replaceAll('"', '""')}"`);
await admin.end();

const server = join(root, "apps/osthelia-id");
for (const script of ["db:reset", "db:seed"])
  execFileSync(process.execPath, [process.env.npm_execpath!, "run", script, "--silent"], { cwd: server, env, stdio: "inherit" });

// Gives the seeded `osthelia` site a service key and the example site's own pages, as an admin would through the admin API.
// The seed lists no pages for it, so its emails would link to the central host.
const siteUrl = process.env.E2E_SITE_URL ?? "http://osthelia.localhost:3002";
const pageUrls = {
  login: `${siteUrl}/login`,
  resetPassword: `${siteUrl}/reset-password`,
  verifyEmail: `${siteUrl}/verify-email`,
  organizationInvitation: `${siteUrl}/organization-invitation`,
};
const sites = new pg.Client({ connectionString: databaseUrl });
await sites.connect();
await sites.query("UPDATE site SET service_key_hash = $1, service_scopes = $2, page_urls = $3 WHERE slug = 'osthelia'", [
  createHash("sha256").update(serviceKey).digest("hex"),
  ["sessions:read", "organizations:create", "organizations:update", "profiles:read"],
  JSON.stringify(pageUrls),
]);
await sites.end();

mkdirSync(dirname(logFile), { recursive: true });
const log = openSync(logFile, "w");
const child: ChildProcess = spawn("node", ["--conditions=@osthelia/source", "src/index.ts"], { cwd: join(server), env, stdio: ["ignore", log, log] });
closeSync(log);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 0));
