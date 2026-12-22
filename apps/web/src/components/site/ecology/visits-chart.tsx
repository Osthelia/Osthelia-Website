"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CarbonMilestoneRow } from "@osthelia/db";
import { groupDays, inRange, periodOf } from "@/lib/carbon/periods";
import type { DayPoint } from "@/lib/carbon/summary";
import { carbonTitle } from "@/lib/carbon/title";
import { PeriodControls, usePeriod, usePeriodLabel } from "./period";
import { Segments, useEcologyFormat } from "./shared";

type Props = { days: DayPoint[]; today: string; visits: { day: string; visits: number; bots: number }[]; milestones: CarbonMilestoneRow[] };

/** Emissions against the visits of our sites, with the dates that explain the changes. */
export function VisitsChart({ days, today, visits, milestones }: Props) {
  const t = useTranslations("ecology.visits");
  const locale = useLocale();
  const format = useFormatter();
  const { number, kilograms, compact } = useEcologyFormat();
  const [view, setView] = useState<"totals" | "intensity">("totals");

  const period = usePeriod(days, today);
  const label = usePeriodLabel(period.range.step);
  const counted = visits.filter((v) => inRange(v.day, period.range));

  // Per visit figures only use the days that have both emissions and counted visits.
  const emissionDays = new Set(days.map((d) => d.day));
  const countedDays = new Set(counted.map((v) => v.day));
  const measured = new Map(
    groupDays(
      days.filter((d) => countedDays.has(d.day)),
      period.range,
    ).map((p) => [p.key, p.gross]),
  );

  const data = groupDays(days, period.range).map(({ key, gross }) => {
    const ofPeriod = counted.filter((v) => periodOf(v.day, period.range.step) === key);
    // A period without visits leaves a gap, not a zero.
    const real = ofPeriod.length ? ofPeriod.reduce((total, v) => total + v.visits, 0) : null;
    const all = ofPeriod.length ? ofPeriod.reduce((total, v) => total + v.visits + v.bots, 0) : null;
    const matched = ofPeriod.filter((v) => emissionDays.has(v.day));
    const perVisit = (count: number) => (count ? ((measured.get(key) ?? 0) * 1000) / count : null);
    const perReal = perVisit(matched.reduce((total, v) => total + v.visits, 0));
    const perAll = perVisit(matched.reduce((total, v) => total + v.visits + v.bots, 0));
    return { period: key, gross, real, all, perReal, perAll };
  });
  const keyOf = (day: string) => periodOf(day, period.range.step);
  const marks = milestones.filter((m) => inRange(m.day, period.range) && data.some((d) => d.period === keyOf(m.day)));
  // Dates of the same period share one line.
  const lines = [...new Set(marks.map((m) => keyOf(m.day)))].map((key) => ({
    key,
    label: marks.flatMap((m, index) => (keyOf(m.day) === key ? [index + 1] : [])).join(", "),
  }));
  const grams = (value: number) => t("grams", { value: number(value, 2) });
  const axis = { tickLine: false, axisLine: false, fontSize: 12, width: 48 } as const;

  return (
    <article className="card mt-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="h3">{t("title")}</h2>
        <Segments
          label={t("view")}
          value={view}
          onChange={setView}
          options={[
            { value: "totals", label: t("totals") },
            { value: "intensity", label: t("intensity") },
          ]}
        />
      </div>
      {visits.length === 0 ? (
        <p className="muted mb-3 text-sm" role="status">
          {t("empty")}
        </p>
      ) : null}
      <PeriodControls {...period} />
      <div className="h-80 w-full" role="img" aria-label={t("label")}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 20, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--color-line)" />
            <XAxis dataKey="period" tickFormatter={label.tick} tickLine={false} axisLine={false} fontSize={12} />
            <YAxis yAxisId="left" tickFormatter={(value: number) => number(value)} {...axis} />
            {view === "totals" ? <YAxis yAxisId="right" orientation="right" tickFormatter={compact} {...axis} /> : null}
            <Tooltip
              cursor={{ stroke: "var(--color-line)" }}
              itemStyle={{ color: "var(--color-ink)" }}
              contentStyle={{ borderRadius: 8, borderColor: "var(--color-line)" }}
              labelFormatter={(value) => label.title(String(value))}
              formatter={(value, name, item) => {
                if (item.dataKey === "gross") return [kilograms(Number(value)), name];
                return [view === "totals" ? number(Number(value), 0) : grams(Number(value)), name];
              }}
            />
            <Legend itemSorter={null} formatter={(value: string) => <span style={{ color: "var(--color-ink)" }}>{value}</span>} />
            {view === "totals" ? (
              <>
                <Line yAxisId="left" dataKey="gross" name={t("emissions")} stroke="#6e35c8" strokeWidth={2} />
                <Line yAxisId="right" dataKey="real" name={t("real")} stroke="#0f8a6a" strokeWidth={2} />
                <Line yAxisId="right" dataKey="all" name={t("all")} stroke="#c2620a" strokeWidth={2} />
              </>
            ) : (
              <>
                <Line yAxisId="left" dataKey="perReal" name={t("real")} stroke="#0f8a6a" strokeWidth={2} />
                <Line yAxisId="left" dataKey="perAll" name={t("all")} stroke="#c2620a" strokeWidth={2} />
              </>
            )}
            {lines.map((line) => (
              <ReferenceLine
                key={line.key}
                yAxisId="left"
                x={line.key}
                stroke="var(--color-ink-muted)"
                strokeDasharray="4 4"
                label={{ value: line.label, position: "top", fontSize: 12, fill: "var(--color-ink)" }}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {marks.length > 0 ? (
        <ol className="mt-4 flex flex-col gap-1 text-sm" aria-label={t("dates")}>
          {marks.map((mark, index) => (
            <li key={mark.id}>
              <strong>{index + 1}.</strong> {carbonTitle(mark, locale)}{" "}
              <span className="text-[var(--color-ink-muted)]">({format.dateTime(new Date(mark.day), { dateStyle: "medium", timeZone: "UTC" })})</span>
            </li>
          ))}
        </ol>
      ) : null}
      <p className="muted mt-4 text-sm">{t("note")}</p>
    </article>
  );
}
