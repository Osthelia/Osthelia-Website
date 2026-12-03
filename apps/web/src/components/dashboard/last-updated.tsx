"use client";

import { ClockIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { cn } from "@osthelia/dashboard-ui/lib/utils";
import { useDashboardSettings } from "./settings-provider";

const UNITS: { unit: Intl.RelativeTimeFormatUnit; seconds: number }[] = [
  { unit: "day", seconds: 86400 },
  { unit: "hour", seconds: 3600 },
  { unit: "minute", seconds: 60 },
];

/** "5 minutes ago" style text, rounded down to the biggest fitting unit. */
function relative(from: Date, now: number, locale: string, justNow: string): string {
  const seconds = Math.round((now - from.getTime()) / 1000);
  if (seconds < 60) return justNow;
  const { unit, seconds: size } = UNITS.find((u) => seconds >= u.seconds) ?? UNITS[UNITS.length - 1]!;
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-Math.floor(seconds / size), unit);
}

/** Small pill showing when data was last changed, relative text with the exact date and time on hover. */
export function LastUpdated({ date, className }: { date: Date | string | null; className?: string }) {
  const t = useTranslations("dashboard.lastUpdated");
  const locale = useLocale();
  const { timeZone } = useDashboardSettings();
  // Null until mounted, so the server and first client render agree.
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const value = date ? new Date(date) : null;
  const valid = value && !Number.isNaN(value.getTime());
  const exact = valid ? new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short", timeZone }).format(value) : undefined;

  return (
    <span
      title={exact}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-card px-3 py-1 text-xs font-medium text-muted-foreground",
        className,
      )}
    >
      <ClockIcon className="size-3.5" aria-hidden="true" />
      {valid ? <span suppressHydrationWarning>{t("label", { time: now === null ? exact! : relative(value, now, locale, t("justNow")) })}</span> : t("never")}
    </span>
  );
}
