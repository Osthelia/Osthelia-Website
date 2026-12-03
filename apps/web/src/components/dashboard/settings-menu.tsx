"use client";

import { Clock, Languages, MonitorIcon, MoonIcon, Palette, Rows2, Rows3, PanelLeft, Settings2, SunIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { localeDisplay, routing, type AppLocale } from "@/i18n/routing";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Segmented } from "@osthelia/dashboard-ui/components/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@osthelia/dashboard-ui/components/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@osthelia/dashboard-ui/components/sheet";
import { useTheme } from "@osthelia/dashboard-ui/components/theme-provider";
import { useDashboardSettings } from "./settings-provider";

function Section({ icon: Icon, title, children }: { icon: React.ElementType; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        <Icon className="size-3.5" aria-hidden="true" />
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Current time in the chosen zone, so the effect of the setting is visible. */
function ZoneClock({ timeZone, locale }: { timeZone: string; locale: string }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (!now) return <span className="h-5" />;
  return (
    <span className="font-mono text-sm tabular-nums">
      {new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium", timeZone }).format(now)}
    </span>
  );
}

export function SettingsMenu() {
  const t = useTranslations("dashboard.settings");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const { density, setDensity, sidebarDensity, setSidebarDensity, timeZoneSetting, setTimeZoneSetting, timeZone } = useDashboardSettings();

  // Listed after mount, the supported zones depend on the runtime.
  const [zones, setZones] = useState<string[]>([]);
  useEffect(() => {
    setZones(Intl.supportedValuesOf("timeZone"));
  }, []);
  const zoneOptions = useMemo(
    () => (timeZoneSetting !== "auto" && !zones.includes(timeZoneSetting) ? [timeZoneSetting, ...zones] : zones),
    [zones, timeZoneSetting],
  );

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" aria-label={t("open")}>
          <Settings2 aria-hidden="true" />
          <span className="hidden sm:inline">{t("title")}</span>
        </Button>
      </SheetTrigger>
      <SheetContent className="gap-0 sm:max-w-sm">
        <SheetHeader className="border-b p-5">
          <SheetTitle>{t("title")}</SheetTitle>
          <SheetDescription>{t("lead")}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-1 flex-col gap-6 overflow-y-auto p-5">
          <Section icon={Palette} title={t("theme")}>
            <Segmented
              label={t("theme")}
              value={theme}
              onValueChange={setTheme}
              options={[
                { value: "light", label: t("themeLight"), icon: SunIcon },
                { value: "dark", label: t("themeDark"), icon: MoonIcon },
                { value: "system", label: t("themeSystem"), icon: MonitorIcon },
              ]}
            />
          </Section>

          <Section icon={Languages} title={t("language")}>
            <Segmented
              label={t("language")}
              value={locale as AppLocale}
              onValueChange={(code) => router.replace(pathname, { locale: code })}
              options={routing.locales.map((code) => ({ value: code, label: localeDisplay[code].name }))}
            />
          </Section>

          <Section icon={Clock} title={t("timezone")}>
            <Select value={timeZoneSetting} onValueChange={setTimeZoneSetting}>
              <SelectTrigger aria-label={t("timezone")} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                <SelectItem value="auto">{t("timezoneAuto", { zone: timeZone })}</SelectItem>
                {zoneOptions.map((zone) => (
                  <SelectItem key={zone} value={zone}>
                    {zone.replaceAll("_", " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex flex-col gap-0.5 rounded-xl bg-muted px-3 py-2">
              <span className="text-xs text-muted-foreground">{t("timezoneNow")}</span>
              <ZoneClock timeZone={timeZone} locale={locale} />
            </div>
          </Section>

          <Section icon={Rows3} title={t("density")}>
            <Segmented
              label={t("density")}
              value={density}
              onValueChange={setDensity}
              options={[
                { value: "normal", label: t("densityNormal"), icon: Rows2 },
                { value: "compact", label: t("densityCompact"), icon: Rows3 },
              ]}
            />
            <p className="text-xs text-muted-foreground">{density === "compact" ? t("densityCompactHint") : t("densityNormalHint")}</p>
          </Section>

          <Section icon={PanelLeft} title={t("sidebarDensity")}>
            <Segmented
              label={t("sidebarDensity")}
              value={sidebarDensity}
              onValueChange={setSidebarDensity}
              options={[
                { value: "normal", label: t("densityNormal"), icon: Rows2 },
                { value: "compact", label: t("densityCompact"), icon: Rows3 },
              ]}
            />
          </Section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
