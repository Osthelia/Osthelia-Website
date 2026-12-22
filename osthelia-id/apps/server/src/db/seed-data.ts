import { hashPassword } from "better-auth/crypto";
import type { Db } from "./index.ts";
import { account, ostheliaAdmin, site, user } from "./schema/index.ts";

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

/** Two sites and one admin for local development. Safe to run again. */
export async function seed(db: Db, adminPassword: string) {
  const password = await hashPassword(adminPassword);
  await db.transaction(async (tx) => {
    await tx
      .insert(site)
      .values([devSite("gc-stats", "GC-Stats", 3001, gcStatsLocales), devSite("osthelia", "Osthelia", 3002)])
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
  });
}
