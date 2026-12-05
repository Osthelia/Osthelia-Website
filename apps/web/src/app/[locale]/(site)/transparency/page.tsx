import { ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { FinanceLedger } from "@/components/site/finance-ledger";
import { ButtonLink } from "@/components/ui/button";
import { PageHead } from "@/components/ui/page-head";
import { Eyebrow } from "@/components/ui/section-head";
import { listPublicFinanceEntries } from "@/db/queries";
import { type AppLocale } from "@/i18n/routing";
import { getFinanceSummary } from "@/lib/finance";
import { SOCIALS } from "@/lib/site";
import { reportError } from "@/lib/monitoring/report-error";

type Props = { params: Promise<{ locale: string }> };

// Entries are edited in the dashboard, so the page is rendered on each request.
export const dynamic = "force-dynamic";

const PROVIDERS = ["infomaniak", "bunny", "exoscale"] as const;
const WHY_PARAGRAPHS = ["p1", "p2"] as const;
const NOTE_PARAGRAPHS = ["n1", "n2", "n3", "n4"] as const;

async function loadEntries() {
  try {
    return await listPublicFinanceEntries();
  } catch (error) {
    reportError("[transparency] could not load the finance entries", error);
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as AppLocale, namespace: "transparency" });
  return { title: t("title"), description: t("lead") };
}

export default async function TransparencyPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("transparency");

  const entries = await loadEntries();

  return (
    <>
      <section className="section">
        <div className="container">
          <PageHead eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />

          <div className="grid-3">
            <article className="card">
              <h2 className="h3">{t("dev.title")}</h2>
              <p className="muted mt-3">{t("dev.body")}</p>
              <p className="muted mt-3">{t("dev.body2")}</p>
              <div className="cta-row">
                <ButtonLink href={SOCIALS.github} variant="secondary" small>
                  {t("dev.link")}
                  <ArrowUpRight aria-hidden="true" strokeWidth={1.6} />
                </ButtonLink>
              </div>
            </article>
            <article className="card">
              <h2 className="h3">{t("funding.title")}</h2>
              <p className="muted mt-3">{t("funding.body")}</p>
              <p className="muted mt-3">{t("funding.body2")}</p>
            </article>
            <article className="card">
              <h2 className="h3">{t("data.title")}</h2>
              <p className="muted mt-3">{t("data.body")}</p>
            </article>
          </div>
        </div>
      </section>

      <section className="section section--soft" aria-labelledby="hosting-title">
        <div className="container">
          <div className="section-head">
            <div className="section-head-title">
              <Eyebrow num="01">{t("hosting.eyebrow")}</Eyebrow>
              <h2 id="hosting-title" className="h2">
                {t("hosting.title")}
              </h2>
            </div>
            <p className="lead">{t("hosting.lead")}</p>
          </div>
          <div className="grid-3">
            {PROVIDERS.map((provider) => (
              <article className="card" key={provider}>
                <div className="meta">
                  <h3 className="h3">{t(`hosting.${provider}.name`)}</h3>
                  <span className="tag">{t(`hosting.${provider}.role`)}</span>
                </div>
                <p className="muted mt-3">{t(`hosting.${provider}.body`)}</p>
              </article>
            ))}
          </div>
          <article className="card mt-6">
            <h3 className="h3">{t("hosting.why.title")}</h3>
            {WHY_PARAGRAPHS.map((key) => (
              <p className="muted mt-3" key={key}>
                {t(`hosting.why.${key}`)}
              </p>
            ))}
            <blockquote className="relative mt-6 rounded-lg border-l-4 border-[#6e35c8] bg-[#6e35c8]/5 px-6 py-5">
              <span aria-hidden="true" className="absolute right-5 top-1 select-none font-serif text-6xl leading-none text-[#6e35c8]/25">
                &rdquo;
              </span>
              <p className="font-semibold">{t("hosting.why.noteTitle")}</p>
              {NOTE_PARAGRAPHS.map((key) => (
                <p className="muted mt-3 italic" key={key}>
                  {t(`hosting.why.${key}`)}
                </p>
              ))}
            </blockquote>
          </article>
        </div>
      </section>

      <section className="section" id="finances" aria-labelledby="finance-title">
        <div className="container">
          <div className="section-head">
            <div className="section-head-title">
              <Eyebrow num="02">{t("finance.eyebrow")}</Eyebrow>
              <h2 id="finance-title" className="h2">
                {t("finance.title")}
              </h2>
            </div>
            <p className="lead">{t("finance.lead")}</p>
          </div>

          {entries === null ? (
            <p className="card muted" role="status">
              {t("finance.unavailable")}
            </p>
          ) : (
            <FinanceLedger entries={entries} balance={getFinanceSummary(entries).balance} />
          )}
        </div>
      </section>
    </>
  );
}
