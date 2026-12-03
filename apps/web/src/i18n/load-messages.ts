import type { AbstractIntlMessages } from "next-intl";
import type { AppLocale } from "./routing";

export async function loadMessages(locale: AppLocale): Promise<AbstractIntlMessages> {
  return (await import(`../messages/${locale}.json`)).default;
}
