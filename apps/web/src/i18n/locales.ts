export type LocaleInfo = {
  /** Language name in the language itself, so it stays readable whatever the current locale. */
  name: string;
  /** Short label (ISO 639-1 uppercased). */
  code: string;
  /** ISO 3166-1 country of the flag. */
  country: string;
  /** BCP 47 tag used for Open Graph and number/date formatting. */
  tag: string;
  dir?: "rtl";
};

/** Every language the selector knows how to display. Enabling one is done in `routing.ts`. */
export const LOCALE_CATALOG = {
  fr: { name: "Français", code: "FR", country: "FR", tag: "fr-FR" },
  en: { name: "English", code: "EN", country: "GB", tag: "en-GB" },
  es: { name: "Español", code: "ES", country: "ES", tag: "es-ES" },
  de: { name: "Deutsch", code: "DE", country: "DE", tag: "de-DE" },
  it: { name: "Italiano", code: "IT", country: "IT", tag: "it-IT" },
  pt: { name: "Português", code: "PT", country: "BR", tag: "pt-BR" },
  nl: { name: "Nederlands", code: "NL", country: "NL", tag: "nl-NL" },
  pl: { name: "Polski", code: "PL", country: "PL", tag: "pl-PL" },
  cs: { name: "Čeština", code: "CS", country: "CZ", tag: "cs-CZ" },
  sv: { name: "Svenska", code: "SV", country: "SE", tag: "sv-SE" },
  da: { name: "Dansk", code: "DA", country: "DK", tag: "da-DK" },
  no: { name: "Norsk", code: "NO", country: "NO", tag: "nb-NO" },
  fi: { name: "Suomi", code: "FI", country: "FI", tag: "fi-FI" },
  el: { name: "Ελληνικά", code: "EL", country: "GR", tag: "el-GR" },
  hu: { name: "Magyar", code: "HU", country: "HU", tag: "hu-HU" },
  ro: { name: "Română", code: "RO", country: "RO", tag: "ro-RO" },
  bg: { name: "Български", code: "BG", country: "BG", tag: "bg-BG" },
  hr: { name: "Hrvatski", code: "HR", country: "HR", tag: "hr-HR" },
  uk: { name: "Українська", code: "UK", country: "UA", tag: "uk-UA" },
  ru: { name: "Русский", code: "RU", country: "RU", tag: "ru-RU" },
  tr: { name: "Türkçe", code: "TR", country: "TR", tag: "tr-TR" },
  ar: { name: "العربية", code: "AR", country: "SA", tag: "ar-SA", dir: "rtl" },
  he: { name: "עברית", code: "HE", country: "IL", tag: "he-IL", dir: "rtl" },
  hi: { name: "हिन्दी", code: "HI", country: "IN", tag: "hi-IN" },
  id: { name: "Bahasa Indonesia", code: "ID", country: "ID", tag: "id-ID" },
  vi: { name: "Tiếng Việt", code: "VI", country: "VN", tag: "vi-VN" },
  th: { name: "ไทย", code: "TH", country: "TH", tag: "th-TH" },
  zh: { name: "简体中文", code: "ZH", country: "CN", tag: "zh-CN" },
  ja: { name: "日本語", code: "JA", country: "JP", tag: "ja-JP" },
  ko: { name: "한국어", code: "KO", country: "KR", tag: "ko-KR" },
  fil: { name: "Filipino", code: "FIL", country: "PH", tag: "fil-PH" },
  "zh-TW": { name: "繁體中文", code: "TW", country: "TW", tag: "zh-TW" },
} as const satisfies Record<string, LocaleInfo>;

export type CatalogLocale = keyof typeof LOCALE_CATALOG;
