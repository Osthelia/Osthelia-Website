"use client";

import { useLocale } from "next-intl";
import { useDashboardSettings } from "./settings-provider";

/** Date and time in the time zone chosen in the dashboard settings. */
export function DateTime({ date, dateOnly }: { date: Date | string; dateOnly?: boolean }) {
  const locale = useLocale();
  const { timeZone } = useDashboardSettings();
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) return <>-</>;
  return <>{new Intl.DateTimeFormat(locale, { dateStyle: "medium", ...(dateOnly ? {} : { timeStyle: "short" }), timeZone }).format(value)}</>;
}
