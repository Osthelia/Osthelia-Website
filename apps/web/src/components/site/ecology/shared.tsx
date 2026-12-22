"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { CarbonSourceValue } from "@osthelia/db/options";
import { cn } from "@/lib/utils";
import { PROVIDER_COLORS } from "./providers";

export function useEcologyFormat() {
  const t = useTranslations("ecology");
  const format = useFormatter();
  const number = (value: number, digits = 1) => format.number(value, { maximumFractionDigits: digits });
  const month = (value: string, length: "short" | "long" = "long") =>
    format.dateTime(new Date(`${value}-01T00:00:00Z`), { month: length, year: length === "long" ? "numeric" : "2-digit", timeZone: "UTC" });
  return {
    number,
    month,
    date: (value: string, length: "short" | "long") =>
      format.dateTime(new Date(value), { day: "numeric", month: length, year: length === "long" ? "numeric" : "2-digit", timeZone: "UTC" }),
    kilograms: (value: number) => t("kilograms", { value: number(value) }),
    compact: (value: number) => format.number(value, { notation: "compact", maximumFractionDigits: 1 }),
  };
}

export function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-full border border-[var(--color-line)] bg-[var(--color-soft)] p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "cursor-pointer rounded-full px-4 py-1.5 text-sm font-medium transition active:scale-95",
            value === option.value ? "bg-white text-[#6e35c8] shadow-sm" : "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Table({ head, rows }: { head: string[]; rows: { key: string; cells: React.ReactNode[] }[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm tabular-nums">
        <thead>
          <tr className="border-b border-[var(--color-line)]">
            {head.map((title, index) => (
              <th key={index} scope="col" className="py-2 pr-4 align-bottom">
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, cells }) => (
            <tr key={key} className="border-b border-[var(--color-line)] last:border-0">
              {cells.map((cell, index) =>
                index === 0 ? (
                  <th key={index} scope="row" className="py-2 pr-4 font-medium">
                    {cell}
                  </th>
                ) : (
                  <td key={index} className="py-2 pr-4 whitespace-nowrap">
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ProviderName({ source }: { source: CarbonSourceValue }) {
  const t = useTranslations("ecology");
  return (
    <span className="inline-flex items-center gap-2">
      <span className="size-2.5 shrink-0 rounded-full" style={{ background: PROVIDER_COLORS[source] }} aria-hidden="true" />
      {t(`providers.${source}`)}
    </span>
  );
}
