import { createHash } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import type { Db } from "./index.ts";
import { account, group, ostheliaAdmin, site, user } from "./schema/index.ts";

export const adminId = "00000000-0000-4000-8000-000000000001";
export const adminEmail = "admin@osthelia.localhost";

// The languages of GC-Stats' next-intl config.
const gcStatsLocales = ["en", "ar", "de", "es", "fil", "fr", "id", "it", "ja", "ko", "pl", "pt", "th", "tr", "vi", "zh", "zh-TW"];

const devSite = (slug: string, name: string, port: number, locales = ["en"]) => {
  const host = `${slug}.localhost:${port}`;
  const url = `http://${host}`;
  return {
    host,
    slug,
    name,
    homeUrl: url,
    pageUrls: {
      login: `${url}/login`,
      resetPassword: `${url}/reset-password`,
      verifyEmail: `${url}/verify-email`,
      organizationInvitation: `${url}/organization-invitation`,
    },
    emailFrom: `no-reply@${slug}.localhost`,
    locales,
    defaultLocale: "en",
    allowedRedirectOrigins: [url],
  };
};

// Tool groups on top of those of migration 0005 (tools:grafana, -admin, tools:argocd, -admin, tools:rustrak, tools:staging).
const toolGroups = [
  { slug: "tools:devs", description: "Developers: staging and PR previews in Argo CD, Grafana editor, Rustrak" },
  { slug: "tools:argocd-preview-staging", description: "Argo CD previews and staging" },
  { slug: "tools:grafana-editor", description: "Grafana editors" },
  { slug: "tools:rustrak-admin", description: "Rustrak administrators" },
  { slug: "tools:queues-admin", description: "Bull Board queues" },
  { slug: "tools:scouting-moderator", description: "GC Scouting moderators" },
  { slug: "tools:tournament-demo", description: "Tournament platform demo" },
];

/** Two sites, one admin and the tool groups for local development. Safe to run again. */
export async function seed(db: Db, adminPassword: string, websiteKey?: string) {
  const password = await hashPassword(adminPassword);
  await db.transaction(async (tx) => {
    await tx
      .insert(site)
      // The Osthelia site lists no pages of its own: its emails link to those of the central host.
      .values([devSite("gc-stats", "GC-Stats", 3001, gcStatsLocales), { ...devSite("osthelia", "Osthelia", 3002), pageUrls: {} }])
      .onConflictDoNothing();
    await tx
      .insert(user)
      .values({ id: adminId, name: "Admin", username: "admin", displayUsername: "admin", email: adminEmail, emailVerified: true, emailEverVerified: true })
      .onConflictDoNothing();
    await tx
      .insert(account)
      .values({ id: adminId, accountId: adminId, providerId: "credential", userId: adminId, password, updatedAt: new Date() })
      .onConflictDoNothing();
    await tx.insert(ostheliaAdmin).values({ userId: adminId }).onConflictDoNothing();
    await tx.insert(group).values(toolGroups).onConflictDoNothing();
    if (websiteKey) {
      // The website reads the team's profiles with its key. A key made in the dashboard is kept.
      const hash = createHash("sha256").update(websiteKey).digest("hex");
      await tx
        .update(site)
        .set({
          serviceKeyHash: sql`coalesce(${site.serviceKeyHash}, ${hash})`,
          serviceScopes: sql`array_append(array_remove(${site.serviceScopes}, 'profiles:read'), 'profiles:read')`,
        })
        .where(eq(site.slug, "osthelia"));
    }
  });
}
