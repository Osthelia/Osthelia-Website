import { ArrowRight, ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { LedgerRow } from "@/components/site/ledger-row";
import { ButtonLink } from "@/components/ui/button";
import { PageHead } from "@/components/ui/page-head";
import { Eyebrow } from "@/components/ui/section-head";
import { type AppLocale } from "@/i18n/routing";
import { loadPublicCarbon } from "@/lib/carbon/public";
import { addTotals, CATEGORIES } from "@/lib/carbon/summary";
import { previousMonth } from "@/lib/carbon/time";
import { getFinanceSummary } from "@/lib/finance";
import { loadPublicFinanceEntries } from "@/lib/public-finance";
import { SOCIALS } from "@/lib/site";
import { cn } from "@/lib/utils";

type Props = { params: Promise<{ locale: string }> };

// Entries are edited in the dashboard, so the page is rendered on each request.
export const dynamic = "force-dynamic";

const PROVIDERS = ["infomaniak", "bunny", "exoscale"] as const;
const WHY_PARAGRAPHS = ["p1", "p2"] as const;
const NOTE_PARAGRAPHS = ["n1", "n2", "n3", "n4"] as const;
const LATEST_ENTRIES = 5;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as AppLocale, namespace: "transparency" });
  return { title: t("title"), description: t("lead") };
}

export default async function TransparencyPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("transparency");
  const ecology = await getTranslations("ecology");

  const format = await getFormatter();
  const [entries, carbon] = await Promise.all([loadPublicFinanceEntries(), loadPublicCarbon()]);

  const euro = (value: number) => format.number(value, { style: "currency", currency: "EUR" });
  const kilograms = (value: number) => ecology("kilograms", { value: format.number(value, { maximumFractionDigits: 1 }) });
  const lastMonth = previousMonth(new Date().toISOString().slice(0, 7));
  const lastMonthName = format.dateTime(new Date(`${lastMonth}-01T00:00:00Z`), { month: "long", year: "numeric", timeZone: "UTC" });

  const lastMonthFinance = getFinanceSummary(entries?.filter((entry) => entry.date.startsWith(lastMonth)) ?? []);
  const latest = [...(entries ?? [])].sort((a, b) => b.date.localeCompare(a.date)).slice(0, LATEST_ENTRIES);
  const balance = getFinanceSummary(entries ?? []).balance;

  const lastMonthCarbon = carbon?.months.find((m) => m.month === lastMonth);
  const yearCarbon = addTotals(carbon?.months.filter((m) => m.month.startsWith(carbon.year)).flatMap((m) => m.providers) ?? []);
  const categories = CATEGORIES.filter((category) => yearCarbon[category] > 0).sort((a, b) => yearCarbon[b] - yearCarbon[a]);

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
            <>
              <dl className="finance-summary">
                <div className="card">
                  <dt>{t("finance.balance")}</dt>
                  <dd className={cn(balance < 0 && "finance-negative")}>{euro(balance)}</dd>
                </div>
                <div className="card">
                  <dt>{t("finance.monthIncome", { month: lastMonthName })}</dt>
                  <dd className="finance-income">{euro(lastMonthFinance.income)}</dd>
                </div>
                <div className="card">
                  <dt>{t("finance.monthExpense", { month: lastMonthName })}</dt>
                  <dd>{euro(lastMonthFinance.expense)}</dd>
                </div>
              </dl>
              {latest.length > 0 ? (
                <>
                  <h3 className="h3 mb-3">{t("finance.latest")}</h3>
                  <ul className="ledger">
                    {latest.map((entry, index) => (
                      <LedgerRow key={`${entry.date}-${entry.label}-${index}`} entry={entry} />
                    ))}
                  </ul>
                </>
              ) : null}
            </>
          )}
          <div className="cta-row">
            <ButtonLink href="/finance" variant="secondary" small>
              {t("finance.link")}
              <ArrowRight aria-hidden="true" strokeWidth={1.6} />
            </ButtonLink>
          </div>
        </div>
      </section>

      <section className="section section--soft" id="ecology" aria-labelledby="ecology-title">
        <div className="container">
          <div className="section-head">
            <div className="section-head-title">
              <Eyebrow num="03">{t("ecology.eyebrow")}</Eyebrow>
              <h2 id="ecology-title" className="h2">
                {t("ecology.title")}
              </h2>
            </div>
            <p className="lead">{t("ecology.lead")}</p>
          </div>
          {carbon && carbon.months.length > 0 ? (
            <>
              <dl className="finance-summary">
                <div className="card">
                  <dt>{t("ecology.yearGross", { year: carbon.year })}</dt>
                  <dd>{kilograms(carbon.yearKilograms)}</dd>
                </div>
                <div className="card">
                  <dt>{t("ecology.yearNet", { year: carbon.year })}</dt>
                  <dd>{kilograms(carbon.yearNetKilograms)}</dd>
                </div>
                <div className="card">
                  <dt className="first-letter:uppercase">{t("ecology.lastMonth", { month: lastMonthName })}</dt>
                  <dd>{lastMonthCarbon ? kilograms(addTotals(lastMonthCarbon.providers).gross) : "-"}</dd>
                </div>
              </dl>
              {categories.length > 0 ? (
                <article className="card">
                  <h3 className="h3">{t("ecology.breakdown", { year: carbon.year })}</h3>
                  <dl className="mt-3">
                    {categories.map((category) => (
                      <div className="flex justify-between gap-4 border-b border-[var(--color-line)] py-2 last:border-0" key={category}>
                        <dt>{ecology(`categories.${category}`)}</dt>
                        <dd className="whitespace-nowrap tabular-nums">{kilograms(yearCarbon[category])}</dd>
                      </div>
                    ))}
                  </dl>
                </article>
              ) : null}
            </>
          ) : (
            <p className="card muted" role="status">
              {t(carbon ? "ecology.none" : "ecology.unavailable")}
            </p>
          )}
          <div className="cta-row">
            <ButtonLink href="/ecology" variant="secondary" small>
              {t("ecology.link")}
              <ArrowRight aria-hidden="true" strokeWidth={1.6} />
            </ButtonLink>
          </div>
        </div>
      </section>
    </>
  );
}
