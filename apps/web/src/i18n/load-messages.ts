import type { AbstractIntlMessages } from "next-intl";
import { routing, type AppLocale } from "./routing";

type Messages = { [key: string]: AbstractIntlMessages | string };

function isPlainObject(value: unknown): value is Messages {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Keys missing from a partial translation fall back to English, then to the default locale. Arrays are replaced, not merged. */
function withFallback(base: Messages, override: Messages): Messages {
  const merged: Messages = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const current = merged[key];
    merged[key] = isPlainObject(value) && isPlainObject(current) ? withFallback(current, value) : value;
  }
  return merged;
}

async function importMessages(locale: AppLocale): Promise<Messages> {
  return (await import(`../messages/${locale}.json`)).default;
}

export async function loadMessages(locale: AppLocale): Promise<AbstractIntlMessages> {
  const messages = await importMessages(locale);
  if (locale === routing.defaultLocale) return messages;
  const base = await importMessages(routing.defaultLocale);
  if (locale === "en") return withFallback(base, messages);
  return withFallback(withFallback(base, await importMessages("en")), messages);
}
