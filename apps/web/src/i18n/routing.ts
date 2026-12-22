import { defineRouting } from "next-intl/routing";
import { LOCALE_CATALOG, type CatalogLocale, type LocaleInfo } from "./locales";

// Add a locale by listing it here (it must exist in `locales.ts`) plus a messages/<locale>.json file.
// French is the default and has no prefix (osthelia.org/), the others do (osthelia.org/en).
export const routing = defineRouting({
  locales: [
    "fr",
    "en",
    "es",
    "pt",
    "tr",
    "ja",
    "ko",
    "de",
    "zh",
    "it",
    "pl",
    "ar",
    "th",
    "id",
    "vi",
    "fil",
    "zh-TW",
  ] as const satisfies readonly CatalogLocale[],
  defaultLocale: "fr",
  localePrefix: "as-needed",
});

export type AppLocale = (typeof routing.locales)[number];

export function localeInfo(locale: string): LocaleInfo {
  return LOCALE_CATALOG[locale as CatalogLocale] ?? { name: locale, code: locale.toUpperCase(), country: "", tag: locale };
}
