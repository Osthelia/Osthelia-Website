"use client";

import { useLocale, useTranslations } from "next-intl";
import { usePathname, Link } from "@/i18n/navigation";
import { localeDisplay, routing, type AppLocale } from "@/i18n/routing";

/** Two locales for now: a single link to the other one. Becomes a menu if more are added. */
export function LocaleSwitcher() {
  const locale = useLocale() as AppLocale;
  const pathname = usePathname();
  const t = useTranslations("common");
  const other = routing.locales.find((l) => l !== locale);
  if (!other) return null;

  return (
    <Link
      href={pathname}
      locale={other}
      className="icon-btn font-mono text-[13px] font-medium"
      lang={other}
      hrefLang={other}
      aria-label={`${t("language")}: ${localeDisplay[other].name}`}
    >
      {localeDisplay[other].code}
    </Link>
  );
}
