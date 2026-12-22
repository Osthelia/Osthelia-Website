import type { MetadataRoute } from "next";
import { listPublicNews } from "@/db/queries";
import { routing } from "@/i18n/routing";
import { reportError } from "@/lib/monitoring/report-error";
import { PROJECTS } from "@/lib/projects";
import { SITE_URL } from "@/lib/site";

const PATHS = [
  "",
  "/news",
  "/team",
  "/transparency",
  "/finance",
  "/ecology",
  "/recruitment",
  "/legal",
  "/ai-usage",
  "/privacy",
  ...PROJECTS.map((project) => `/projects/${project.slug}`),
];

const urlFor = (locale: string, path: string) => `${SITE_URL}${locale === routing.defaultLocale ? "" : `/${locale}`}${path}`;

/** Slugs of the listed articles. The sitemap still works without them when the database is down. */
async function newsPaths(): Promise<string[]> {
  try {
    return (await listPublicNews()).map((item) => `/news/${item.slug}`);
  } catch (error) {
    reportError("[sitemap] could not load the news", error);
    return [];
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return [...PATHS, ...(await newsPaths())].flatMap((path) =>
    routing.locales.map((locale) => ({
      url: urlFor(locale, path) || SITE_URL,
      changeFrequency: "monthly" as const,
      priority: path === "" ? 1 : 0.6,
      alternates: { languages: Object.fromEntries(routing.locales.map((l) => [l, urlFor(l, path) || SITE_URL])) },
    })),
  );
}
