import type { AbstractIntlMessages } from "next-intl";
import { routing, type AppLocale } from "./routing";

type Messages = { [key: string]: AbstractIntlMessages | string };

/** Keys missing from a partial translation fall back to the default locale. */
function withFallback(base: Messages, override: Messages): Messages {
  const merged: Messages = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const current = merged[key];
    merged[key] =
      typeof value === "object" && typeof current === "object" ? withFallback(current as Messages, value as Messages) : value;
  }
  return merged;
}

async function importMessages(locale: AppLocale): Promise<Messages> {
  return (await import(`../messages/${locale}.json`)).default;
}

export async function loadMessages(locale: AppLocale): Promise<AbstractIntlMessages> {
  const messages = await importMessages(locale);
  if (locale === routing.defaultLocale) return messages;
  return withFallback(await importMessages(routing.defaultLocale), messages);
}
