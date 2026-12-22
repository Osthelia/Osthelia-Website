import pg from "pg";
import { loadSites } from "../auth/auth.ts";
import { createDb } from "../db/index.ts";
import { consoleSender, resendSender } from "../email/send.ts";
import { createSiteEmails } from "../email/site-emails.ts";
import { gcsSiteSlug, importGcs, notifyRenames, readSource } from "../import/gc-stats.ts";

const flags = process.argv.slice(2);
// Emails can't be a dry run, so --notify needs --apply.
if (flags.some((flag) => flag !== "--apply" && flag !== "--notify") || (flags.includes("--notify") && !flags.includes("--apply"))) {
  console.error("Usage: import-gc-stats [--apply [--notify]]");
  process.exit(1);
}
const apply = flags.includes("--apply");
const notify = flags.includes("--notify");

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
      await emails.usernameChanged({ email }, previous, username, request);
      console.log(`Told user ${userId} about the new username`);
    });
    if (failed.length) {
      console.error(`${failed.length} email(s) not sent, run again with --apply --notify`);
      process.exitCode = 1;
    }
  }
} finally {
  await db.$client.end();
}
