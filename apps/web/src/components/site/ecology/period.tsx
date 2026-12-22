"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import type { Range, Step } from "@/lib/carbon/periods";
import type { DayPoint } from "@/lib/carbon/summary";
import { Segments, useEcologyFormat } from "./shared";

/** Date range and interval of one chart, everything by default. */
export function usePeriod(days: DayPoint[], today: string) {
  const first = days.reduce((min, point) => (point.day < min ? point.day : min), today);
  const [range, setRange] = useState<Range>({ from: first, to: today, step: "month" });
  return { range, setRange, first, today };
}

export function PeriodControls({ range, setRange, first, today }: ReturnType<typeof usePeriod>) {
  const t = useTranslations("ecology.period");
  const date = (key: "from" | "to") => (
    <label className="flex items-center gap-2 text-sm">
      {t(key)}
      <input
        type="date"
        value={range[key]}
        min={first}
        max={today}
        // An emptied field goes back to the full history.
        onChange={(event) => setRange({ ...range, [key]: event.target.value || (key === "from" ? first : today) })}
        className="cursor-pointer rounded-full border border-[var(--color-line)] bg-white px-3 py-1.5 text-sm active:opacity-70"
      />
    </label>
  );

  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-center gap-3">
        {date("from")}
        {date("to")}
        <Segments<Step>
          label={t("step")}
          value={range.step}
          onChange={(step) => setRange({ ...range, step })}
          options={[
            { value: "week", label: t("week") },
            { value: "month", label: t("month") },
          ]}
        />
      </div>
      {range.from > range.to ? (
        <p className="mt-2 text-sm text-red-600" role="alert">
          {t("invalid")}
        </p>
      ) : null}
    </div>
  );
}

/** Axis and tooltip labels of a week or month. */
export function usePeriodLabel(step: Step) {
  const t = useTranslations("ecology.period");
  const { month, date } = useEcologyFormat();
  return {
    tick: (key: string) => (step === "month" ? month(key, "short") : date(key, "short")),
    title: (key: string) => (step === "month" ? month(key) : t("weekOf", { date: date(key, "long") })),
  };
}
