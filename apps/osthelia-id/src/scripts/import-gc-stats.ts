import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import pg from "pg";
import { loadSites } from "../auth/auth.ts";
import { createDb } from "../db/index.ts";
import { consoleSender, resendSender } from "../email/send.ts";
import { createSiteEmails } from "../email/site-emails.ts";
import { gcsSiteSlug, importGcs, notifyRenames, readSource } from "../import/gc-stats.ts";
import { verifyGcs } from "../import/gc-stats-verify.ts";

const usage = "Usage: import-gc-stats [--apply [--notify]] | --verify [--sample-logins <file>]";
const flagOptions = { apply: { type: "boolean" }, notify: { type: "boolean" }, verify: { type: "boolean" }, "sample-logins": { type: "string" } } as const;
const flags = (() => {
  try {
    return parseArgs({ options: flagOptions }).values;
  } catch {
    console.error(usage);
    process.exit(1);
  }
})();
// Emails can't be a dry run, so --notify needs --apply. --verify only reads.
if ((flags.notify && !flags.apply) || (flags.verify && (flags.apply || flags.notify)) || (flags["sample-logins"] && !flags.verify)) {
  console.error(usage);
  process.exit(1);
}
const apply = flags.apply === true;
const notify = flags.notify === true;

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

const options = { sourceSecret: required("GCS_AUTH_SECRET"), targetSecret: required("BETTER_AUTH_SECRET"), apply };
const centralUrl = new URL(required("CENTRAL_URL"));
const resendKey = process.env.RESEND_API_KEY;
if (notify && process.env.NODE_ENV === "production" && !resendKey) throw new Error("RESEND_API_KEY is not set");

const client = new pg.Client({ connectionString: required("GCS_DATABASE_URL") });
await client.connect();
const source = await readSource(client).finally(() => client.end());

const db = createDb();
try {
  if (flags.verify) await verify();
  else await runImport();
} finally {
  await db.$client.end();
}

async function verify() {
  // A JSON list of `{ "email", "password" }` to try against the imported passwords.
  const sampleLogins = flags["sample-logins"] ? JSON.parse(await readFile(flags["sample-logins"], "utf8")) : [];
  const verification = await verifyGcs(db, source, { ...options, sampleLogins });
  console.log(JSON.stringify(verification, null, 2));
  console.log(verification.passed ? "Verification passed" : `Verification failed: ${verification.mismatches.length} mismatch(es)`);
  if (!verification.passed) process.exitCode = 1;
}

async function runImport() {
  const report = await importGcs(db, source, options);
  console.log(JSON.stringify(report, null, 2));
  if (report.problems.length) {
    console.error(`${report.problems.length} problem(s), nothing was written`);
    process.exitCode = 1;
  } else {
    console.log(apply ? "Import done" : "Dry run, nothing was written. Add --apply to import.");
  }

  if (notify && !report.problems.length) {
    const sites = await loadSites(db);
    const gcsSite = sites.find(({ slug }) => slug === gcsSiteSlug)!;
    const emails = createSiteEmails({ sites, centralHost: centralUrl.host, sendEmail: resendKey ? resendSender(resendKey) : consoleSender });
    // Emails are written for the site the request came in on.
    const request = new Request(`${centralUrl.protocol}//${gcsSite.host}/`);
    const failed = await notifyRenames(db, report.renames, async ({ userId, previous, username, email }) => {
      if (previous === null) await emails.usernameAssigned({ email }, username, request);
      else await emails.usernameChanged({ email }, previous, username, request);
      console.log(`Told user ${userId} about the new username`);
    });
    if (failed.length) {
      console.error(`${failed.length} email(s) not sent, run again with --apply --notify`);
      process.exitCode = 1;
    }
  }
}
