"use client";

import { Search, ShieldCheck, ShieldOff, UserX } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useTransition, type FormEvent } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";
import type { AdminUser } from "@osthelia/id-contract";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { DateTime } from "../date-time";
import { AccountLink } from "./account-link";
import { IdentityAlert } from "./identity-alert";
import { useAccountActions } from "./use-account-actions";

export function AccountsManager({ users, query }: { users: AdminUser[]; query: string }) {
  const t = useTranslations("dashboard.identity");
  const router = useRouter();
  const pathname = usePathname();
  const [searching, startSearch] = useTransition();
  const actions = useAccountActions();
  const { items, pending } = actions;

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("query") ?? "").trim();
    startSearch(() => router.push(value ? `${pathname}?query=${encodeURIComponent(value)}` : pathname));
  }

  const columns = useMemo<ColumnDef<AdminUser>[]>(() => {
    return [
      {
        accessorKey: "name",
        header: ({ column }) => <SortHeader column={column}>{t("name")}</SortHeader>,
        cell: ({ row }) => <AccountLink id={row.original.id}>{row.original.name}</AccountLink>,
      },
      { id: "username", accessorFn: (user) => user.username ?? "-", header: ({ column }) => <SortHeader column={column}>{t("username")}</SortHeader> },
      {
        accessorKey: "email",
        header: ({ column }) => <SortHeader column={column}>{t("email")}</SortHeader>,
        cell: ({ row }) => (
          <span>
            {row.original.email} {!row.original.email_verified ? <span className="text-muted-foreground">{t("accounts.unverified")}</span> : null}
          </span>
        ),
      },
      {
        accessorKey: "osthelia_admin",
        header: ({ column }) => <SortHeader column={column}>{t("role")}</SortHeader>,
        cell: ({ row }) => (
          <Badge variant={row.original.osthelia_admin ? "success" : "secondary"}>
            {row.original.osthelia_admin ? t("accounts.admin") : t("accounts.user")}
          </Badge>
        ),
      },
      {
        accessorKey: "two_factor_enabled",
        header: ({ column }) => <SortHeader column={column}>{t("twoFactor")}</SortHeader>,
        cell: ({ row }) => {
          const enabled = row.original.two_factor_enabled;
          const label = enabled ? t("accounts.twoFactorOn") : t("accounts.twoFactorOff");
          return (
            <span role="img" aria-label={label} title={label}>
              {enabled ? <ShieldCheck className="size-4 text-primary" /> : <ShieldOff className="size-4 text-muted-foreground" />}
            </span>
          );
        },
      },
      {
        accessorKey: "created_at",
        header: ({ column }) => <SortHeader column={column}>{t("accounts.joined")}</SortHeader>,
        cell: ({ row }) => <DateTime date={row.original.created_at} />,
      },
      {
        accessorKey: "id",
        header: ({ column }) => <SortHeader column={column}>{t("accountId")}</SortHeader>,
        cell: ({ row }) => <code className="font-mono text-xs">{row.original.id}</code>,
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end gap-1">
            {items(row.original).map(({ label, Icon, onClick }) => (
              <Button key={label} type="button" variant="ghost" size="icon-sm" aria-label={label} title={label} onClick={onClick} disabled={pending}>
                <Icon aria-hidden="true" />
              </Button>
            ))}
          </div>
        ),
      },
    ];
    // `items` only captures setters and translations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, pending]);

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={search} role="search" className="flex flex-col gap-2 sm:flex-row">
        <Input
          name="query"
          type="search"
          defaultValue={query}
          placeholder={t("accounts.searchLabel")}
          aria-label={t("accounts.searchLabel")}
          className="sm:max-w-md"
        />
        <Button type="submit" variant="outline" disabled={searching}>
          <Search aria-hidden="true" />
          {t("accounts.search")}
        </Button>
      </form>
      <IdentityAlert failure={actions.failure} />
      <DataTable columns={columns} data={users} getRowId={(row) => row.id} empty={<EmptyAccounts label={t("accounts.none")} />} />
      {actions.dialogs}
    </div>
  );
}

function EmptyAccounts({ label }: { label: string }) {
  return (
    <span className="flex items-center justify-center gap-2">
      <UserX className="size-4" aria-hidden="true" />
      {label}
    </span>
  );
}
