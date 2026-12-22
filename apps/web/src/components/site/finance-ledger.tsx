"use client";

import { CalendarRange, ChevronLeft, ChevronRight } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState, type CSSProperties } from "react";
import { LedgerRow } from "@/components/site/ledger-row";
import { Button } from "@/components/ui/button";
import { getFinanceSummary, type PublicFinanceEntry } from "@/lib/finance";
import { cn } from "@/lib/utils";

export type LedgerEntry = PublicFinanceEntry;

const PERIODS = [3, 6, 12, "all"] as const;
type Period = (typeof PERIODS)[number];

const PAGE_SIZE = 10;

/** First day (YYYY-MM-DD) of the month `months - 1` months before the given date. */
function windowStart(anchor: string, months: number) {
  const year = Number(anchor.slice(0, 4));
  const month = Number(anchor.slice(5, 7));
  const start = new Date(Date.UTC(year, month - months, 1));
  return start.toISOString().slice(0, 10);
}

export function FinanceLedger({ entries, balance }: { entries: LedgerEntry[]; balance: number }) {
  const t = useTranslations("transparency.finance");
  const format = useFormatter();
  const [period, setPeriod] = useState<Period>(3);
  const [page, setPage] = useState(1);

  const euro = (value: number) => format.number(value, { style: "currency", currency: "EUR" });

  // Newest first, the window ends at the latest movement so the list is never empty.
  const sorted = useMemo(() => [...entries].sort((a, b) => b.date.localeCompare(a.date)), [entries]);
  const visible = useMemo(() => {
    const latest = sorted[0];
    if (period === "all" || !latest) return sorted;
    const start = windowStart(latest.date, period);
    return sorted.filter((entry) => entry.date >= start);
  }, [sorted, period]);

  const summary = useMemo(() => getFinanceSummary(visible), [visible]);

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const rows = visible.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const changePeriod = (next: Period) => {
    setPeriod(next);
    setPage(1);
  };

  return (
    <div>
      <div className="ledger-toolbar">
        <p className="period-label">
          <CalendarRange aria-hidden="true" strokeWidth={1.6} />
          {t("period.label")}
        </p>
        <div className="period-switch" role="group" aria-label={t("period.label")} style={{ "--index": PERIODS.indexOf(period) } as CSSProperties}>
          <span className="period-thumb" aria-hidden="true" />
          {PERIODS.map((value) => (
            <button
              key={value}
              type="button"
              className={cn("period-item", period === value && "is-active")}
              aria-pressed={period === value}
              onClick={() => changePeriod(value)}
            >
              {value === "all" ? t("period.all") : t("period.months", { count: value })}
            </button>
          ))}
        </div>
      </div>

      <dl className="finance-summary">
        <div className="card">
          <dt>{t("income")}</dt>
          <dd className="finance-income">{euro(summary.income)}</dd>
        </div>
        <div className="card">
          <dt>{t("expense")}</dt>
          <dd>{euro(summary.expense)}</dd>
        </div>
        <div className="card">
          <dt>{t("balance")}</dt>
          <dd className={cn(balance < 0 && "finance-negative")}>{euro(balance)}</dd>
        </div>
      </dl>

      <p className="muted ledger-count" aria-live="polite">
        {t("count", { count: visible.length })}
      </p>

      <ul className="ledger" aria-label={t("ledger")}>
        {rows.map((entry, index) => (
          <LedgerRow key={`${entry.date}-${entry.label}-${index}`} entry={entry} />
        ))}
      </ul>

      {pageCount > 1 ? (
        <nav className="pagination" aria-label={t("pagination.label")}>
          <Button variant="secondary" small disabled={current === 1} onClick={() => setPage(current - 1)} aria-label={t("pagination.previous")}>
            <ChevronLeft aria-hidden="true" strokeWidth={1.6} />
          </Button>
          <p className="pagination-status">{t("pagination.status", { page: current, total: pageCount })}</p>
          <Button variant="secondary" small disabled={current === pageCount} onClick={() => setPage(current + 1)} aria-label={t("pagination.next")}>
            <ChevronRight aria-hidden="true" strokeWidth={1.6} />
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
