"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Select } from "@/components/ui/select";
import { addTotals, CATEGORIES, USAGE_FIELDS, type PublicMonth, type UsageField } from "@/lib/carbon/summary";
import { ProviderName, Table, useEcologyFormat } from "./shared";

/** Usage and emissions of one month, provider by provider. */
export function MonthDetail({ months }: { months: PublicMonth[] }) {
  const t = useTranslations("ecology");
  const { month, kilograms, number, compact } = useEcologyFormat();
  const [selected, setSelected] = useState(months.at(-1)!.month);
  const providers = months.find((m) => m.month === selected)!.providers;
  const total = addTotals(providers);
  const usage = (field: UsageField, value: number) =>
    value === 0 ? "-" : field.endsWith("Tokens") ? compact(value) : number(value, field.endsWith("TbMonths") ? 2 : 0);
  // Columns nobody used that month are left out.
  const fields = USAGE_FIELDS.filter((field) => total[field] > 0);
  const rows = [
    ...providers.map((p) => ({ key: p.source, name: <ProviderName source={p.source} />, totals: p })),
    { key: "total", name: t("table.total"), totals: total },
  ];

  return (
    <article className="card mt-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="h3">{t("detail.title")}</h2>
        <div className="w-56">
          <Select
            id="detail-month"
            name="detail-month"
            value={selected}
            placeholder={t("table.month")}
            options={[...months].reverse().map((m) => ({ value: m.month, label: month(m.month) }))}
            onChange={setSelected}
          />
        </div>
      </div>

      <h3 className="mb-2 font-semibold">{t("detail.emissions")}</h3>
      <Table
        head={[t("table.provider"), t("measure.gross"), t("table.compensated"), t("measure.net"), t("table.share")]}
        rows={rows.map(({ key, name, totals }) => ({
          key,
          cells: [
            name,
            kilograms(totals.gross),
            kilograms(totals.compensated),
            kilograms(totals.net),
            total.gross > 0 ? `${number((totals.gross / total.gross) * 100)} %` : "-",
          ],
        }))}
      />

      {fields.length > 0 ? (
        <>
          <h3 className="mt-6 mb-2 font-semibold">{t("detail.usage")}</h3>
          <Table
            head={[t("table.provider"), ...fields.map((field) => t(`usage.${field}`))]}
            rows={rows.map(({ key, name, totals }) => ({ key, cells: [name, ...fields.map((field) => usage(field, totals[field]))] }))}
          />
        </>
      ) : null}

      <h3 className="mt-6 mb-2 font-semibold">{t("detail.categories")}</h3>
      <Table
        head={[t("table.provider"), ...CATEGORIES.map((category) => t(`categories.${category}`))]}
        rows={rows.map(({ key, name, totals }) => ({ key, cells: [name, ...CATEGORIES.map((category) => kilograms(totals[category]))] }))}
      />
    </article>
  );
}
