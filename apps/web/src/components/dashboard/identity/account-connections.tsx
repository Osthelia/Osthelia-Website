"use client";

import { AppWindow, Link2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import type { AdminUserDetail } from "@osthelia/id-contract";
import { Card, CardContent, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { DateTime } from "../date-time";
import { Logo } from "../logo";

type Linked = AdminUserDetail["linked_accounts"][number];
type Consent = AdminUserDetail["oauth_consents"][number];
type Site = AdminUserDetail["sites"][number];

const PROVIDERS = { discord: "Discord", twitch: "Twitch", twitter: "X" } as const;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** Sign in providers, applications and sites of one account. */
export function AccountConnections({ user }: { user: AdminUserDetail }) {
  const t = useTranslations("dashboard.identity");

  const columns = useMemo(() => {
    const dateColumn = <T,>(key: keyof T & string, label: string): ColumnDef<T> => ({
      accessorKey: key,
      header: ({ column }) => <SortHeader column={column}>{label}</SortHeader>,
      cell: ({ getValue }) => <DateTime date={getValue() as string} />,
    });
    const linked: ColumnDef<Linked>[] = [
      {
        accessorKey: "provider",
        header: ({ column }) => <SortHeader column={column}>{t("account.provider")}</SortHeader>,
        cell: ({ row }) => (
          <span className="flex items-center gap-2">
            <Logo name={PROVIDERS[row.original.provider]} src={null} icon={Link2} className="size-6" />
            {PROVIDERS[row.original.provider]}
          </span>
        ),
      },
      {
        id: "username",
        accessorFn: (row) => row.username ?? "-",
        header: ({ column }) => <SortHeader column={column}>{t("username")}</SortHeader>,
      },
      {
        accessorKey: "id",
        header: ({ column }) => <SortHeader column={column}>{t("account.providerId")}</SortHeader>,
        cell: ({ row }) => <code className="font-mono text-xs">{row.original.id}</code>,
      },
      dateColumn<Linked>("linked_at", t("account.linkedAt")),
    ];
    const consents: ColumnDef<Consent>[] = [
      {
        id: "client",
        accessorFn: (row) => row.client_name ?? row.client_id,
        header: ({ column }) => <SortHeader column={column}>{t("account.application")}</SortHeader>,
        cell: ({ row }) => {
          const name = row.original.client_name ?? row.original.client_id;
          return (
            <span className="flex items-center gap-2">
              <Logo name={name} src={row.original.logo_uri} icon={AppWindow} square className="size-6" />
              {name}
            </span>
          );
        },
      },
      {
        id: "scopes",
        accessorFn: (row) => row.scopes.join(" "),
        header: ({ column }) => <SortHeader column={column}>{t("account.scopes")}</SortHeader>,
      },
      dateColumn<Consent>("granted_at", t("account.grantedAt")),
    ];
    const sites: ColumnDef<Site>[] = [
      { accessorKey: "name", header: ({ column }) => <SortHeader column={column}>{t("activity.site")}</SortHeader> },
      dateColumn<Site>("last_seen_at", t("account.lastSeen")),
    ];
    return { linked, consents, sites };
  }, [t]);

  return (
    <>
      <Section title={t("account.linked")}>
        <DataTable columns={columns.linked} data={user.linked_accounts} getRowId={(row) => `${row.provider}:${row.id}`} empty={t("account.noLinked")} />
      </Section>
      <Section title={t("account.applications")}>
        <DataTable columns={columns.consents} data={user.oauth_consents} getRowId={(row) => row.client_id} empty={t("account.noApplications")} />
      </Section>
      <Section title={t("account.sites")}>
        <DataTable columns={columns.sites} data={user.sites} getRowId={(row) => row.id} empty={t("account.noSites")} />
      </Section>
    </>
  );
}
