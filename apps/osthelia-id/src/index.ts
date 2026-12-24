import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { loadSites } from "./auth/auth.ts";
import { type SocialCredentials, socialProviderIds } from "./auth/social.ts";
import { parseLegalLinks } from "./legal-links.ts";
import { createDb } from "./db/index.ts";
import { pictureService } from "./profile/pictures.ts";
import { isSecureUrl } from "./host.ts";
import { consoleSender, resendSender } from "./email/send.ts";
import { runWebhookWorker } from "./webhooks/delivery.ts";

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

function secret(name: string, value: string): string;
function secret(name: string, value: string | undefined): string | undefined;
function secret(name: string, value: string | undefined) {
  if (value !== undefined && value.length < 32) throw new Error(`${name} must be at least 32 characters, for example from \`openssl rand -base64 32\``);
  return value;
}

const port = Number(process.env.PORT ?? 3000);
const centralUrl = new URL(required("CENTRAL_URL"));
if (!isSecureUrl(centralUrl)) throw new Error("CENTRAL_URL must be an https URL");

// Without a key, emails are printed: only for local development.
const resendKey = process.env.NODE_ENV === "production" ? required("RESEND_API_KEY") : process.env.RESEND_API_KEY;

const db = createDb();
const socialProviders: SocialCredentials = {};
for (const provider of socialProviderIds) {
  const prefix = provider.toUpperCase();
  if (process.env[`${prefix}_CLIENT_ID`] || process.env[`${prefix}_CLIENT_SECRET`]) {
    socialProviders[provider] = { clientId: required(`${prefix}_CLIENT_ID`), clientSecret: required(`${prefix}_CLIENT_SECRET`) };
  }
}

// A site's old login cookies can be exchanged for sessions until this time, during its move to Osthelia ID.
function upgradeUntil(value: string | undefined) {
  if (!value) return undefined;
  const until = new Date(value);
  if (Number.isNaN(until.getTime())) throw new Error("SESSION_UPGRADE_UNTIL must be a date and time, for example 2027-02-01T00:00:00Z");
  return until;
}

// Picture uploads need the CDN bucket and the moderation key. Without all of them they are refused.
function pictureUploads() {
  const { OPENAI_API_KEY, S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_PUBLIC_URL } = process.env;
  if (!OPENAI_API_KEY || !S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
    console.warn("Profile picture uploads are off: set OPENAI_API_KEY and the S3_ variables");
    return undefined;
  }
  return pictureService({
    openaiApiKey: OPENAI_API_KEY,
    endpoint: S3_ENDPOINT,
    region: S3_REGION,
    bucket: S3_BUCKET,
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
    publicUrl: S3_PUBLIC_URL || "https://cdn.osthelia.org",
  });
}

// Sites added later take effect after a restart.
const sites = await loadSites(db);

const { app, internal } = createApp({
  db,
  sites,
  centralUrl,
  passkeyRpId: required("PASSKEY_RP_ID"),
  optionalAdminTwoFactor: process.env.DEV_OPTIONAL_ADMIN_2FA === "true",
  secret: secret("BETTER_AUTH_SECRET", required("BETTER_AUTH_SECRET")),
  cronSecret: secret("CRON_SECRET", process.env.CRON_SECRET || undefined),
  socialProviders,
  trustedProxies: (process.env.TRUSTED_PROXIES ?? "127.0.0.0/8,::1")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean),
  legalLinks: parseLegalLinks(
    process.env.NODE_ENV === "production" ? required("OSTHELIA_TERMS_URL") : process.env.OSTHELIA_TERMS_URL,
    process.env.NODE_ENV === "production" ? required("OSTHELIA_PRIVACY_URL") : process.env.OSTHELIA_PRIVACY_URL,
  ),
  sendEmail: resendKey ? resendSender(resendKey) : consoleSender,
  pictures: pictureUploads(),
  sessionUpgradeUntil: upgradeUntil(process.env.SESSION_UPGRADE_UNTIL),
});

const server = serve({ fetch: app.fetch, port }, () => console.log(`Listening on port ${port}`));

const internalServer = serve({
  fetch: internal.fetch,
  // Loopback only outside production, unless a container needs it to be reached from its host.
  hostname: process.env.INTERNAL_HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1"),
  port: Number(process.env.INTERNAL_PORT ?? 3003),
});

const webhookShutdown = new AbortController();
const webhookWorker = runWebhookWorker(db, webhookShutdown.signal);

// As PID 1 in a container, Node ignores these signals unless they are handled.
function shutdown() {
  webhookShutdown.abort();
  const closeServer = (listener: typeof server) => new Promise<void>((resolve) => listener.close(() => resolve()));
  void Promise.all([closeServer(server), closeServer(internalServer), webhookWorker]).then(() => db.$client.end());
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, shutdown);
}
