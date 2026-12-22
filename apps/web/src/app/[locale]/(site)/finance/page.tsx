import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { FinanceLedger } from "@/components/site/finance-ledger";
import { PageHead } from "@/components/ui/page-head";
import { type AppLocale } from "@/i18n/routing";
import { getFinanceSummary } from "@/lib/finance";
import { loadPublicFinanceEntries } from "@/lib/public-finance";

type Props = { params: Promise<{ locale: string }> };

// Entries are edited in the dashboard, so the page is rendered on each request.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as AppLocale, namespace: "financePage" });
  return { title: t("title"), description: t("lead") };
}

export default async function FinancePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("financePage");
  const finance = await getTranslations("transparency.finance");
  const entries = await loadPublicFinanceEntries();

  return (
    <section className="section">
      <div className="container">
        <PageHead eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />
        {entries === null ? (
          <p className="card muted" role="status">
            {finance("unavailable")}
          </p>
        ) : (
          <FinanceLedger entries={entries} balance={getFinanceSummary(entries).balance} />
        )}
      </div>
    </section>
  );
}
