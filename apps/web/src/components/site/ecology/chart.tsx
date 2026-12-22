"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { groupDays } from "@/lib/carbon/periods";
import type { DayPoint } from "@/lib/carbon/summary";
import { PeriodControls, usePeriod, usePeriodLabel } from "./period";
import { PROVIDER_COLORS, sortSources } from "./providers";
import { Segments, useEcologyFormat } from "./shared";

export function EcologyChart({ days, today }: { days: DayPoint[]; today: string }) {
  const t = useTranslations("ecology");
  const { number, kilograms } = useEcologyFormat();
  const [view, setView] = useState<"compare" | "providers">("compare");
  const [measure, setMeasure] = useState<"gross" | "net">("gross");
  const period = usePeriod(days, today);
  const label = usePeriodLabel(period.range.step);
  const sources = sortSources(days.map((point) => point.source));

  const data = groupDays(days, period.range).map((group) => ({
    period: group.key,
    gross: group.gross,
    net: group.net,
    ...Object.fromEntries(sources.map((source) => [source, group.sources[source]?.[measure] ?? 0])),
  }));
  const bars =
    view === "compare"
      ? [
          { key: "gross", name: t("measure.gross"), color: "#6e35c8", stack: undefined },
          { key: "net", name: t("measure.net"), color: "#0f8a6a", stack: undefined },
        ]
      : sources.map((source) => ({ key: source, name: t(`providers.${source}`), color: PROVIDER_COLORS[source], stack: "co2" }));

  return (
    <article className="card mt-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="h3">{t("chart.title")}</h2>
        <div className="flex flex-wrap gap-2">
          <Segments
            label={t("chart.view")}
            value={view}
            onChange={setView}
            options={[
              { value: "compare", label: t("chart.compare") },
              { value: "providers", label: t("chart.providers") },
            ]}
          />
          {view === "providers" ? (
            <Segments
              label={t("chart.measure")}
              value={measure}
              onChange={setMeasure}
              options={[
                { value: "gross", label: t("measure.gross") },
                { value: "net", label: t("measure.net") },
              ]}
            />
          ) : null}
        </div>
      </div>
      <PeriodControls {...period} />
      <div className="h-80 w-full" role="img" aria-label={t("chart.label")}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
            <CartesianGrid vertical={false} stroke="var(--color-line)" />
            <XAxis dataKey="period" tickFormatter={label.tick} tickLine={false} axisLine={false} fontSize={12} />
            <YAxis tickFormatter={(value: number) => number(value)} tickLine={false} axisLine={false} fontSize={12} width={48} />
            <Tooltip
              cursor={{ fill: "var(--color-soft)" }}
              itemStyle={{ color: "var(--color-ink)" }}
              contentStyle={{ borderRadius: 8, borderColor: "var(--color-line)" }}
              labelFormatter={(value) => label.title(String(value))}
              formatter={(value, name) => [kilograms(Number(value)), name]}
            />
            <Legend itemSorter={null} formatter={(value: string) => <span style={{ color: "var(--color-ink)" }}>{value}</span>} />
            {bars.map(({ key, name, color, stack }) => (
              <Bar
                key={key}
                dataKey={key}
                name={name}
                stackId={stack}
                fill={color}
                // The white outline keeps a gap between stacked parts.
                stroke="#ffffff"
                strokeWidth={1}
                maxBarSize={40}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </article>
  );
}
