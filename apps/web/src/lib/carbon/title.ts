type Titled = { titleFr: string; titleEn: string; titleTranslations: Record<string, string> };

export function carbonTitle(row: Titled, locale: string): string {
  if (locale === "fr") return row.titleFr;
  return row.titleTranslations[locale] || row.titleEn;
}
