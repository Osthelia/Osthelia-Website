"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { Select } from "@/components/ui/select";
import { addTotals, USAGE_FIELDS, type PublicMonth, type Totals } from "@/lib/carbon/summary";
import { sortSources } from "./providers";
import { Table, useEcologyFormat } from "./shared";

/** Two months side by side, with the difference. */
export function MonthCompare({ months }: { months: PublicMonth[] }) {
  const t = useTranslations("ecology");
  const format = useFormatter();
  const { month, kilograms, number, compact } = useEcologyFormat();
  const [first, setFirst] = useState((months.at(-2) ?? months.at(-1)!).month);
  const [second, setSecond] = useState(months.at(-1)!.month);
  const providersOf = (key: string) => months.find((m) => m.month === key)!.providers;
  const a = providersOf(first);
  const b = providersOf(second);
  const totals = { a: addTotals(a), b: addTotals(b) };

  const change = (before: number, after: number) =>
    before === 0 ? "-" : format.number((after - before) / before, { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" });
  const row = (key: string, label: string, before: number, after: number, show: (value: number) => string) => ({
    key,
    cells: [label, show(before), show(after), change(before, after)],
  });
  const measures: (keyof Totals)[] = ["gross", "compensated", "net"];
  const label = (key: keyof Totals) => (key === "compensated" ? t("table.compensated") : t(`measure.${key as "gross" | "net"}`));

  const rows = [
    ...measures.map((key) => row(key, label(key), totals.a[key], totals.b[key], kilograms)),
    ...sortSources([...a, ...b].map((p) => p.source)).map((source) =>
      row(source, t(`providers.${source}`), a.find((p) => p.source === source)?.gross ?? 0, b.find((p) => p.source === source)?.gross ?? 0, kilograms),
    ),
    ...USAGE_FIELDS.filter((field) => totals.a[field] > 0 || totals.b[field] > 0).map((field) =>
      row(field, t(`usage.${field}`), totals.a[field], totals.b[field], field.endsWith("Tokens") ? compact : (value) => number(value, 2)),
    ),
  ];
  const options = [...months].reverse().map((m) => ({ value: m.month, label: month(m.month) }));

  return (
    <article className="card mt-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="h3">{t("compare.title")}</h2>
        <div className="flex flex-wrap gap-2">
          <div className="w-56">
            <Select id="compare-first" name="compare-first" value={first} placeholder={t("compare.first")} options={options} onChange={setFirst} />
          </div>
          <div className="w-56">
            <Select id="compare-second" name="compare-second" value={second} placeholder={t("compare.second")} options={options} onChange={setSecond} />
          </div>
        </div>
      </div>
      <Table head={[t("compare.measure"), month(first), month(second), t("compare.change")]} rows={rows} />
    </article>
  );
}
