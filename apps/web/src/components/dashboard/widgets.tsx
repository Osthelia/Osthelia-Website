"use client";

import { Building2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { DateTime } from "./date-time";
import { Logo } from "./logo";
import { MiniBadge, MiniTable, type MiniTableRow } from "./mini-table";

function Named({ name, logo, icon }: { name: string; logo: string | null; icon: React.ElementType }) {
  return (
    <>
      <Logo name={name} src={logo} icon={icon} square className="size-5 rounded-md" />
      <span className="truncate text-xs font-bold">{name}</span>
    </>
  );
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
