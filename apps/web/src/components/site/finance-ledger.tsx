"use client";

import { ArrowUpRight, CalendarRange, ChevronLeft, ChevronRight, Info } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState, type CSSProperties } from "react";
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
        {rows.map((entry, index) => {
          const income = entry.type === "income";
          return (
            <li className="ledger-row" key={`${entry.date}-${entry.label}-${index}`}>
              <time className="ledger-date" dateTime={entry.date}>
                {format.dateTime(new Date(entry.date), { dateStyle: "medium", timeZone: "UTC" })}
              </time>
              <div className="ledger-main">
                <p className="ledger-label">{entry.label}</p>
                {entry.counterparty ? <p className="ledger-desc">{t(income ? "from" : "to", { name: entry.counterparty })}</p> : null}
                {entry.description ? <p className="ledger-desc">{entry.description}</p> : null}
                <div className="ledger-tags">
                  <span className={cn("tag", income ? "tag--accent" : "tag--rose")}>{t(`categories.${entry.category}`)}</span>
                  {entry.receiptUrl || entry.sourceUrl ? (
                    <a className="text-link" href={entry.receiptUrl ?? entry.sourceUrl} target="_blank" rel="noopener noreferrer">
                      {t("receipt")}
                      <ArrowUpRight aria-hidden="true" strokeWidth={1.6} />
                    </a>
                  ) : null}
                </div>
              </div>
              <p className={cn("ledger-amount", income && !entry.paidFromBalance && "finance-income", entry.paidFromBalance && "ledger-amount--balance")}>
                {entry.paidFromBalance ? (
                  <span className="ledger-info">
                    <button type="button" className="ledger-info-button" aria-label={t("balanceInfo.label")} aria-describedby={`balance-info-${index}`}>
                      <Info aria-hidden="true" strokeWidth={1.6} />
                    </button>
                    <span id={`balance-info-${index}`} role="tooltip" className="ledger-info-tip">
                      {t("balanceInfo.text")}
                    </span>
                  </span>
                ) : null}
                <span className="sr-only">{t(income ? "incomeEntry" : "expenseEntry")}</span>
                {income ? "+" : "-"} {euro(entry.amount)}
              </p>
            </li>
          );
        })}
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
