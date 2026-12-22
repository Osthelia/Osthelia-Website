import { requireDashboardAccess } from "@/lib/dashboard/access";
import { ArrowDownLeft, ArrowUpRight, Handshake, Scale, type LucideIcon } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getDashboardStats, getLastUpdate, listRecentFinanceEntries, listSponsors } from "@/db/queries";
import { formatDate, formatEuros } from "@/components/dashboard/money";
import { LastUpdated } from "@/components/dashboard/last-updated";
import { PageTitle } from "@/components/dashboard/page-title";
import { SponsorsWidget } from "@/components/dashboard/widgets";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, StatCard } from "@osthelia/dashboard-ui/components/card";
import { Table, TableBody, TableCell, TableRow } from "@osthelia/dashboard-ui/components/table";

function hostname(href: string): string {
  try {
    return new URL(href).hostname;
  } catch {
    return href;
  }
}

export default async function DashboardOverviewPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard");
  const finance = await getTranslations("dashboard.finance");
  const locale = await getLocale();
  const [stats, recent, sponsors, lastUpdate] = await Promise.all([getDashboardStats(), listRecentFinanceEntries(5), listSponsors(), getLastUpdate()]);

  const cards: {
    label: string;
    value: string;
    href: "/dashboard/finance" | "/dashboard/sponsors";
    icon: LucideIcon;
    tone: "primary" | "success" | "destructive" | "info" | "warning";
  }[] = [
    { label: t("overview.balance"), value: formatEuros(stats.balanceCents, locale), href: "/dashboard/finance", icon: Scale, tone: "primary" },
    { label: t("overview.income"), value: formatEuros(stats.incomeCents, locale), href: "/dashboard/finance", icon: ArrowDownLeft, tone: "success" },
    { label: t("overview.expenses"), value: formatEuros(stats.expenseCents, locale), href: "/dashboard/finance", icon: ArrowUpRight, tone: "destructive" },
    { label: t("overview.sponsors"), value: String(stats.sponsors), href: "/dashboard/sponsors", icon: Handshake, tone: "warning" },
  ];

  return (
    <>
      <PageTitle title={t("overview.title")} lead={t("overview.lead")} action={<LastUpdated date={lastUpdate} />} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <Link key={card.label} href={card.href} className="group rounded-2xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <StatCard
              label={card.label}
              value={card.value}
              icon={card.icon}
              tone={card.tone}
              className="h-full transition-colors group-hover:border-primary/40"
            />
          </Link>
        ))}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>{t("overview.recent")}</CardTitle>
              <CardDescription>{t("overview.recentLead")}</CardDescription>
            </CardHeader>
            <CardContent>
              {recent.length === 0 ? (
                <p className="text-sm text-muted-foreground">{finance("empty")}</p>
              ) : (
                <Table>
                  <TableBody>
                    {recent.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(entry.date, locale)}</TableCell>
                        <TableCell className="font-medium">{entry.label}</TableCell>
                        <TableCell>
                          <Badge variant={entry.type === "income" ? "success" : "destructive"}>{finance(`types.${entry.type}`)}</Badge>
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {entry.type === "income" ? "+" : "-"}
                          {formatEuros(entry.amountCents, locale)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
        <SponsorsWidget
          title={t("overview.sponsorsTitle")}
          items={sponsors.map((sponsor) => ({
            slug: sponsor.slug,
            name: sponsor.name,
            logo: sponsor.logo,
            href: sponsor.href,
            host: hostname(sponsor.href),
            updatedAt: sponsor.updatedAt,
          }))}
        />
      </div>
    </>
  );
}
