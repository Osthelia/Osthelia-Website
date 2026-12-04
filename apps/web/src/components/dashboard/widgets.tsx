"use client";

import { Building2, Trophy } from "lucide-react";
import { useTranslations } from "next-intl";
import { DateTime } from "./date-time";
import { Logo } from "./logo";
import { MiniBadge, MiniTable, StatusDot, type MiniTableRow } from "./mini-table";

type Pagination = { page: number; totalPages: number; total: number; onPageChange: (page: number) => void };

function Named({ name, logo, icon }: { name: string; logo: string | null; icon: React.ElementType }) {
  return (
    <>
      <Logo name={name} src={logo} icon={icon} square className="size-5 rounded-md" />
      <span className="truncate text-xs font-bold">{name}</span>
    </>
  );
}

export type TournamentTab = "live" | "upcoming" | "inactive";
export type TournamentItem = {
  id: string;
  name: string;
  logo: string | null;
  region: string;
  regionColor: string;
  startDate: Date;
  active: boolean;
  href: string;
};

/** Tournaments split in live, upcoming and inactive tabs. */
export function TournamentsWidget({
  tab,
  onTabChange,
  items,
  pagination,
}: {
  tab: TournamentTab;
  onTabChange: (tab: TournamentTab) => void;
  items: TournamentItem[];
  pagination?: Pagination;
}) {
  const t = useTranslations("dashboard.widgets.tournaments");
  const rows: MiniTableRow[] = items.map((item) => ({
    id: item.id,
    href: item.href,
    top: {
      start: <Named name={item.name} logo={item.logo} icon={Trophy} />,
      end: (
        <>
          <StatusDot active={item.active} label={t(item.active ? "statusActive" : "statusInactive")} />
          <DateTime date={item.startDate} dateOnly />
        </>
      ),
    },
    bottom: { start: <MiniBadge color={item.regionColor}>{item.region}</MiniBadge> },
  }));
  return (
    <MiniTable
      tabs={(["live", "upcoming", "inactive"] as const).map((key) => ({ key, label: t(key) }))}
      activeTab={tab}
      onTabChange={(key) => onTabChange(key as TournamentTab)}
      rows={rows}
      empty={t("empty")}
      pagination={pagination}
    />
  );
}

export type MatchItem = {
  id: string;
  href: string;
  a: { name: string; logo: string | null };
  b: { name: string; logo: string | null };
  score: [number, number] | null;
  status: "live" | "pending";
  scheduledAt: Date | null;
};

/** Live then upcoming matches, with both sides, the score and the schedule. */
export function MatchesWidget({ items, pagination }: { items: MatchItem[]; pagination?: Pagination }) {
  const t = useTranslations("dashboard.widgets.matches");
  const rows: MiniTableRow[] = items.map((item) => ({
    id: item.id,
    href: item.href,
    top: {
      start: (
        <div className="grid min-w-0 flex-1 grid-cols-[1fr_auto_1fr] items-center gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <Named name={item.a.name} logo={item.a.logo} icon={Building2} />
          </div>
          <span className="px-1 text-xs font-black text-muted-foreground">{item.score ? `${item.score[0]} - ${item.score[1]}` : t("vs")}</span>
          <div className="flex min-w-0 flex-row-reverse items-center gap-1.5">
            <Logo name={item.b.name} src={item.b.logo} icon={Building2} square className="size-5 rounded-md" />
            <span className="truncate text-xs font-bold">{item.b.name}</span>
          </div>
        </div>
      ),
    },
    bottom: {
      start: <MiniBadge color={item.status === "live" ? "var(--destructive)" : "var(--success)"}>{t(item.status)}</MiniBadge>,
      end: item.scheduledAt ? <DateTime date={item.scheduledAt} /> : "-",
    },
  }));
  return <MiniTable title={t("title")} rows={rows} empty={t("empty")} pagination={pagination} />;
}

export type ModificationItem = { id: string; href: string; name: string | null; logo: string | null; event: string; author: string | null; at: Date };

/** Latest changes made on an entity, with who did them and when. */
export function ModificationsWidget({ title, items, pagination }: { title: string; items: ModificationItem[]; pagination?: Pagination }) {
  const t = useTranslations("dashboard.widgets.modifications");
  const rows: MiniTableRow[] = items.map((item) => ({
    id: item.id,
    href: item.href,
    top: { start: <Named name={item.name ?? t("deleted")} logo={item.logo} icon={Building2} />, end: <DateTime date={item.at} /> },
    bottom: { start: <MiniBadge>{item.event}</MiniBadge>, end: item.author ?? t("system") },
  }));
  return <MiniTable title={title} rows={rows} empty={t("empty")} pagination={pagination} />;
}

export type SponsorItem = { slug: string; name: string; logo: string | null; href: string; host: string; updatedAt: Date };

/** Sponsors with their logo, link and last change. */
export function SponsorsWidget({ title, items }: { title: string; items: SponsorItem[] }) {
  const t = useTranslations("dashboard.widgets.sponsors");
  const rows: MiniTableRow[] = items.map((item) => ({
    id: item.slug,
    href: item.href,
    external: true,
    top: { start: <Named name={item.name} logo={item.logo} icon={Building2} />, end: <DateTime date={item.updatedAt} dateOnly /> },
    bottom: { start: <MiniBadge>{t("partner")}</MiniBadge>, end: item.host },
  }));
  return <MiniTable title={title} rows={rows} empty={t("empty")} />;
}
