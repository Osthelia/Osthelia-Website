"use client";

import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { addTotals, CATEGORIES, USAGE_FIELDS, type PublicMonth } from "@/lib/carbon/summary";
import { previousMonth } from "@/lib/carbon/time";
import { Table, useEcologyFormat } from "./shared";

const CSV_FIELDS = ["gross", "compensated", "net", ...CATEGORIES, ...USAGE_FIELDS] as const;

/** Raw figures, one line per month and provider, in kilograms. */
function toCsv(months: PublicMonth[]) {
  const lines = months.flatMap((m) => m.providers.map((p) => [m.month, p.source, ...CSV_FIELDS.map((field) => String(p[field]))].join(",")));
  return [["month", "provider", ...CSV_FIELDS].join(","), ...lines].join("\n");
}

function download(months: PublicMonth[]) {
  const url = URL.createObjectURL(new Blob([toCsv(months)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "osthelia-carbon.csv";
  link.click();
  URL.revokeObjectURL(url);
}

export function History({ months }: { months: PublicMonth[] }) {
  const t = useTranslations("ecology");
  const { month, kilograms } = useEcologyFormat();
  const totals = months.map((m) => ({ month: m.month, ...addTotals(m.providers) }));

  return (
    <article className="card mt-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="h3">{t("table.title")}</h2>
        <Button variant="secondary" small onClick={() => download(months)}>
          <Download aria-hidden="true" strokeWidth={1.6} />
          {t("table.download")}
        </Button>
      </div>
      <Table
        head={[t("table.month"), t("measure.gross"), t("table.compensated"), t("measure.net"), t("table.change")]}
        rows={totals
          .map((row, index) => {
            const before = totals[index - 1];
            const previous = before?.month === previousMonth(row.month) ? before.gross : undefined;
            const delta = previous === undefined ? null : row.gross - previous;
            return {
              key: row.month,
              cells: [
                month(row.month),
                kilograms(row.gross),
                kilograms(row.compensated),
                kilograms(row.net),
                delta === null ? "-" : `${delta > 0 ? "+" : ""}${kilograms(delta)}`,
              ],
            };
          })
          .reverse()}
      />
    </article>
  );
}
