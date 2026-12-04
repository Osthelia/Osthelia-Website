"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { LOCALE_CATALOG } from "@/i18n/locales";
import { localeInfo } from "@/i18n/routing";
import { LocaleFlag } from "@/components/ui/locale-flag";
import { LastUpdated } from "./last-updated";
import { SelectField } from "./select-field";
import { MatchesWidget, ModificationsWidget, SponsorsWidget, TournamentsWidget, type MatchItem, type TournamentItem, type TournamentTab } from "./widgets";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms);

const TOURNAMENTS: Record<TournamentTab, TournamentItem[]> = {
  live: [
    { id: "t1", name: "Nova Cup", logo: "/logo.png", region: "EMEA", regionColor: "#7cb800", startDate: ago(2 * DAY), active: true, href: "#" },
    { id: "t2", name: "Pixel Open", logo: null, region: "North America", regionColor: "#ff6b35", startDate: ago(DAY), active: true, href: "#" },
    {
      id: "t3",
      name: "Aurora Series",
      logo: "https://example.invalid/aurora.png",
      region: "Pacific",
      regionColor: "#00a8d6",
      startDate: ago(3 * DAY),
      active: false,
      href: "#",
    },
  ],
  upcoming: [
    {
      id: "t4",
      name: "Winter Masters",
      logo: null,
      region: "International",
      regionColor: "#665400",
      startDate: new Date(Date.now() + 9 * DAY),
      active: true,
      href: "#",
    },
  ],
  inactive: [],
};

const MATCHES: MatchItem[] = [
  {
    id: "m1",
    href: "#",
    a: { name: "Nova Esports", logo: "/logo.png" },
    b: { name: "Pixel Wolves", logo: null },
    score: [1, 0],
    status: "live",
    scheduledAt: ago(HOUR),
  },
  {
    id: "m2",
    href: "#",
    a: { name: "Aurora", logo: "https://example.invalid/aurora.png" },
    b: { name: "Nova Esports", logo: "/logo.png" },
    score: null,
    status: "pending",
    scheduledAt: new Date(Date.now() + 2 * DAY),
  },
];

function Showcase({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-medium text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

/** Display components of the dashboard, newest first: add each new element at the top. */
export function PlaygroundComponents() {
  const t = useTranslations("dashboard.playground.components");
  const w = useTranslations("dashboard.playground.components.widgets");
  const [tab, setTab] = useState<TournamentTab>("live");
  const [page, setPage] = useState(1);
  const [language, setLanguage] = useState("fr");

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{t("title")}</h2>
        <p className="text-sm text-muted-foreground">{t("lead")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("localePicker.title")}</CardTitle>
          <CardDescription>{t("localePicker.lead")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <SelectField
            className="max-w-xs"
            aria-label={t("localePicker.title")}
            value={language}
            onValueChange={setLanguage}
            options={Object.keys(LOCALE_CATALOG).map((code) => ({
              value: code,
              label: localeInfo(code).name,
              keywords: [localeInfo(code).code],
              icon: <LocaleFlag locale={code} />,
            }))}
          />
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <LocaleFlag locale="fr" />
            <LocaleFlag locale="ja" />
            <LocaleFlag locale="unknown" />
            <span>{t("localePicker.fallback")}</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{w("title")}</CardTitle>
          <CardDescription>{w("lead")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
          <Showcase title={w("tournaments")}>
            <TournamentsWidget
              tab={tab}
              onTabChange={(next) => {
                setTab(next);
                setPage(1);
              }}
              items={TOURNAMENTS[tab]}
              pagination={tab === "live" ? { page, totalPages: 3, total: 7, onPageChange: setPage } : undefined}
            />
          </Showcase>
          <Showcase title={w("matches")}>
            <MatchesWidget items={MATCHES} />
          </Showcase>
          <Showcase title={w("modifications")}>
            <ModificationsWidget
              title={w("modifications")}
              items={[
                { id: "c1", href: "#", name: "Nova Esports", logo: "/logo.png", event: "updated", author: "Lacy", at: ago(7 * 60_000) },
                { id: "c2", href: "#", name: "Pixel Wolves", logo: null, event: "created", author: null, at: ago(3 * DAY) },
                { id: "c3", href: "#", name: null, logo: null, event: "deleted", author: "Lacy", at: ago(5 * DAY) },
              ]}
            />
          </Showcase>
          <Showcase title={w("sponsors")}>
            <SponsorsWidget
              title={w("sponsors")}
              items={[
                { slug: "a", name: "UptimeRobot", logo: null, href: "https://uptimerobot.com", host: "uptimerobot.com", updatedAt: ago(2 * DAY) },
                { slug: "b", name: "Nova Esports", logo: "/logo.png", href: "https://example.com", host: "example.com", updatedAt: ago(9 * DAY) },
              ]}
            />
          </Showcase>
          <Showcase title={w("empty")}>
            <ModificationsWidget title={w("modifications")} items={[]} />
          </Showcase>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("lastUpdated.title")}</CardTitle>
          <CardDescription>{t("lastUpdated.lead")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <LastUpdated date={new Date()} />
          <LastUpdated date={ago(7 * 60_000)} />
          <LastUpdated date={ago(3 * DAY)} />
          <LastUpdated date={null} />
        </CardContent>
      </Card>
    </section>
  );
}
