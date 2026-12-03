import { ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { ButtonLink } from "@/components/ui/button";
import { PageHead } from "@/components/ui/page-head";
import { Eyebrow } from "@/components/ui/section-head";
import { type AppLocale } from "@/i18n/routing";
import { FINANCE_ENTRIES, getFinanceSummary } from "@/lib/finance";
import { SOCIALS } from "@/lib/site";
import { cn } from "@/lib/utils";

type Props = { params: Promise<{ locale: string }> };

const PROVIDERS = ["infomaniak", "bunny", "exoscale"] as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as AppLocale, namespace: "transparency" });
  return { title: t("title"), description: t("lead") };
}

export default async function TransparencyPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("transparency");
  const format = await getFormatter();

  const euro = (value: number) => format.number(value, { style: "currency", currency: "EUR" });
  const summary = getFinanceSummary(FINANCE_ENTRIES);
  const entries = [...FINANCE_ENTRIES].reverse();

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

          <dl className="finance-summary">
            <div className="card">
              <dt>{t("finance.income")}</dt>
              <dd className="finance-income">{euro(summary.income)}</dd>
            </div>
            <div className="card">
              <dt>{t("finance.expense")}</dt>
              <dd>{euro(summary.expense)}</dd>
            </div>
            <div className="card">
              <dt>{t("finance.balance")}</dt>
              <dd className={cn(summary.balance < 0 && "finance-negative")}>{euro(summary.balance)}</dd>
            </div>
          </dl>

          <ul className="ledger" aria-label={t("finance.ledger")}>
            {entries.map((entry, index) => {
              const description = entry.description?.[locale as AppLocale];
              const income = entry.type === "income";
              return (
                <li className="ledger-row" key={`${entry.date}-${entry.label}-${index}`}>
                  <time className="ledger-date" dateTime={entry.date}>
                    {format.dateTime(new Date(entry.date), { dateStyle: "medium", timeZone: "UTC" })}
                  </time>
                  <div className="ledger-main">
                    <p className="ledger-label">{entry.label}</p>
                    {description ? <p className="ledger-desc">{description}</p> : null}
                    <div className="ledger-tags">
                      <span className={cn("tag", income ? "tag--accent" : "tag--rose")}>{t(`finance.categories.${entry.category}`)}</span>
                      {entry.sourceUrl ? (
                        <a className="text-link" href={entry.sourceUrl} target="_blank" rel="noopener noreferrer">
                          {t("finance.receipt")}
                          <ArrowUpRight aria-hidden="true" strokeWidth={1.6} />
                        </a>
                      ) : null}
                    </div>
                  </div>
                  <p className={cn("ledger-amount", income && "finance-income")}>
                    <span className="sr-only">{t(income ? "finance.incomeEntry" : "finance.expenseEntry")}</span>
                    {income ? "+" : "-"} {euro(entry.amount)}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </>
  );
}
