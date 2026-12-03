import { defineRouting } from "next-intl/routing";

// Add a locale by adding its entry here plus a messages/<locale>.json file.
// French is the default and has no prefix (osthelia.org/), the others do (osthelia.org/en).
export const routing = defineRouting({
  locales: ["fr", "en"],
  defaultLocale: "fr",
  localePrefix: "as-needed",
});

export type AppLocale = (typeof routing.locales)[number];

export const localeDisplay: Record<AppLocale, { name: string; code: string }> = {
  fr: { name: "Français", code: "FR" },
  en: { name: "English", code: "EN" },
};
