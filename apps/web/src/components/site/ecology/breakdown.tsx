"use client";

import { useTranslations } from "next-intl";
import { addTotals, CATEGORIES, type PublicCarbon } from "@/lib/carbon/summary";
import { PROVIDER_COLORS, sortSources } from "./providers";
import { useEcologyFormat } from "./shared";

type Share = { key: string; label: string; value: number; color: string };

/** The current year at a glance: total, what is deducted, and where it comes from. */
export function Breakdown({ report }: { report: PublicCarbon }) {
  const t = useTranslations("ecology");
  const { number, kilograms } = useEcologyFormat();
  const providers = report.months.filter((m) => m.month.startsWith(report.year)).flatMap((m) => m.providers);
  const year = addTotals(providers);
  const current = report.months.find((m) => m.month === report.currentMonth);
  const month = current ? addTotals(current.providers) : null;

  const categories = CATEGORIES.map((category) => ({
    key: category,
    label: t(`categories.${category}`),
    value: year[category],
    color: "#6e35c8",
  }));
  const sources = sortSources(providers.map((p) => p.source)).map((source) => ({
    key: source,
    label: t(`providers.${source}`),
    value: addTotals(providers.filter((p) => p.source === source)).gross,
    color: PROVIDER_COLORS[source],
  }));

  // Gross minus net, as an offset above 100 % deducts no more than what was emitted.
  const figures = [
    { key: "gross", label: t("measure.gross"), value: year.gross },
    { key: "deducted", label: t("breakdown.deducted"), value: year.gross - year.net },
    { key: "net", label: t("measure.net"), value: year.net },
  ];

  return (
    <article className="card" aria-labelledby="breakdown-title">
      <h2 id="breakdown-title" className="h3">
        {t("breakdown.title", { year: report.year })}
      </h2>
      <dl className="mt-4 grid gap-4 sm:grid-cols-3">
        {figures.map(({ key, label, value }) => (
          <div key={key} className="rounded-xl bg-[var(--color-soft)] p-4">
            <dt className="text-sm text-[var(--color-ink-muted)]">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{kilograms(value)}</dd>
          </div>
        ))}
      </dl>

      {year.gross > 0 ? (
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <Shares title={t("breakdown.byCategory")} shares={categories} total={year.gross} />
          <Shares title={t("breakdown.byProvider")} shares={sources} total={year.gross} />
        </div>
      ) : null}

      <p className="muted mt-6 text-sm">{t("breakdown.hours", { year: report.year, value: number(year.instanceHours, 0) })}</p>
      {month ? (
        <p className="muted mt-1 text-sm">
          {t("breakdown.month", { gross: kilograms(month.gross), net: kilograms(month.net), hours: number(month.instanceHours, 0) })}
        </p>
      ) : null}
    </article>
  );
}

/** Parts of the total, largest first, empty ones left out. */
function Shares({ title, shares, total }: { title: string; shares: Share[]; total: number }) {
  const { number, kilograms } = useEcologyFormat();

  return (
    <div>
      <h3 className="mb-3 font-semibold">{title}</h3>
      <ul className="flex flex-col gap-3">
        {shares
          .filter((share) => share.value > 0)
          .sort((a, b) => b.value - a.value)
          .map(({ key, label, value, color }) => (
            <li key={key}>
              <div className="flex flex-wrap justify-between gap-x-3 text-sm">
                <span>{label}</span>
                <span className="tabular-nums">
                  <strong>{number((value / total) * 100)} %</strong> <span className="text-[var(--color-ink-muted)]">({kilograms(value)})</span>
                </span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-[var(--color-soft)]" aria-hidden="true">
                <div className="h-full rounded-full" style={{ width: `${(value / total) * 100}%`, background: color }} />
              </div>
            </li>
          ))}
      </ul>
    </div>
  );
}
