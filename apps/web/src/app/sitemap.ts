import type { MetadataRoute } from "next";
import { routing } from "@/i18n/routing";
import { PROJECTS } from "@/lib/projects";
import { SITE_URL } from "@/lib/site";

const PATHS = ["", "/team", "/transparency", "/recruitment", "/legal", "/ai-usage", "/privacy", ...PROJECTS.map((project) => `/projects/${project.slug}`)];

const urlFor = (locale: string, path: string) => `${SITE_URL}${locale === routing.defaultLocale ? "" : `/${locale}`}${path}`;

export default function sitemap(): MetadataRoute.Sitemap {
  return PATHS.flatMap((path) =>
    routing.locales.map((locale) => ({
      url: urlFor(locale, path) || SITE_URL,
      changeFrequency: "monthly" as const,
      priority: path === "" ? 1 : 0.6,
      alternates: { languages: Object.fromEntries(routing.locales.map((l) => [l, urlFor(l, path) || SITE_URL])) },
    })),
  );
}
