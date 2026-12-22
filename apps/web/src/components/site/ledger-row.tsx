import { ArrowUpRight, Info } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId } from "react";
import { type PublicFinanceEntry } from "@/lib/finance";
import { cn } from "@/lib/utils";

export function LedgerRow({ entry }: { entry: PublicFinanceEntry }) {
  const t = useTranslations("transparency.finance");
  const format = useFormatter();
  const balanceInfoId = useId();
  const income = entry.type === "income";
  const euro = (value: number) => format.number(value, { style: "currency", currency: "EUR" });

  return (
    <li className="ledger-row">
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
            <button type="button" className="ledger-info-button" aria-label={t("balanceInfo.label")} aria-describedby={balanceInfoId}>
              <Info aria-hidden="true" strokeWidth={1.6} />
            </button>
            <span id={balanceInfoId} role="tooltip" className="ledger-info-tip">
              {t("balanceInfo.text")}
            </span>
          </span>
        ) : null}
        <span className="sr-only">{t(income ? "incomeEntry" : "expenseEntry")}</span>
        {income ? "+" : "-"} {euro(entry.amount)}
      </p>
    </li>
  );
}
