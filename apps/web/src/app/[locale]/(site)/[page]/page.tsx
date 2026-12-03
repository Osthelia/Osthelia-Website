import { setRequestLocale } from "next-intl/server";
import { ComingSoon } from "@/components/site/coming-soon";
import { routing } from "@/i18n/routing";

// Pages still to build (see PROJECT.md). Anything else is a 404.
const PAGES = ["recruitment", "legal", "ai-usage", "privacy"];

export const dynamicParams = false;

export function generateStaticParams() {
  return routing.locales.flatMap((locale) => PAGES.map((page) => ({ locale, page })));
}

export default async function PendingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ComingSoon />;
}
