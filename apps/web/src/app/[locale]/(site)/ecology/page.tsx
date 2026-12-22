import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ProviderActions } from "@/components/site/ecology/actions";
import { Breakdown } from "@/components/site/ecology/breakdown";
import { EcologyChart } from "@/components/site/ecology/chart";
import { MonthCompare } from "@/components/site/ecology/compare";
import { History } from "@/components/site/ecology/history";
import { MonthDetail } from "@/components/site/ecology/month-detail";
import { VisitsChart } from "@/components/site/ecology/visits-chart";
import { PageHead } from "@/components/ui/page-head";
import { type AppLocale } from "@/i18n/routing";
import { loadPublicCarbon } from "@/lib/carbon/public";

type Props = { params: Promise<{ locale: string }> };

export const dynamic = "force-dynamic";

const NOTES = ["method", "limits", "offsets", "excluded"] as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as AppLocale, namespace: "ecology" });
  return { title: t("title"), description: t("lead") };
}

export default async function EcologyPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("ecology");
  const report = await loadPublicCarbon();

  return (
    <>
      <section className="section">
        <div className="container">
          <PageHead eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />
          {!report || report.months.length === 0 ? (
            <p className="card muted" role="status">
              {t(report ? "empty" : "unavailable")}
            </p>
          ) : (
            <>
              <Breakdown report={report} />
              <VisitsChart days={report.days} today={report.today} visits={report.visits} milestones={report.milestones} />
              <EcologyChart days={report.days} today={report.today} />
              <MonthDetail months={report.months} />
              <MonthCompare months={report.months} />
              <History months={report.months} />
            </>
          )}
        </div>
      </section>

      {report && report.actions.length > 0 ? (
        <section className="section section--soft" aria-labelledby="actions-title">
          <div className="container">
            <h2 id="actions-title" className="h2 mb-3">
              {t("actions.title")}
            </h2>
            <p className="lead mb-8">{t("actions.lead")}</p>
            <ProviderActions actions={report.actions} today={report.today} />
          </div>
        </section>
      ) : null}

      <section className="section">
        <div className="container grid gap-4 md:grid-cols-2">
          {NOTES.map((note) => (
            <article className="card" key={note}>
              <h2 className="h3">{t(`notes.${note}.title`)}</h2>
              <p className="muted mt-3">{t(`notes.${note}.body`)}</p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
