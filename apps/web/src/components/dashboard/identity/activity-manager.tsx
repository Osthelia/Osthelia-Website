"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState, useTransition, type FormEvent } from "react";
import { loadActivity, type IdentityFailure } from "@/actions/identity";
import type { AccountActivityEntry, AccountActivityPage } from "@osthelia/id-contract";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { DateTime } from "../date-time";
import { IdentityAlert } from "./identity-alert";

export function ActivityManager({ first }: { first: AccountActivityPage }) {
  const t = useTranslations("dashboard.identity");
  const [userId, setUserId] = useState("");
  const [page, setPage] = useState(first);
  const [failure, setFailure] = useState<IdentityFailure | null>(null);
  const [pending, startTransition] = useTransition();

  function load(user: string, before?: string) {
    startTransition(async () => {
      const result = await loadActivity(user, before);
      if (!result.ok) return setFailure(result);
      setFailure(null);
      setPage((current) => ({ entries: before ? [...current.entries, ...result.data.entries] : result.data.entries, next_cursor: result.data.next_cursor }));
    });
  }

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const user = String(new FormData(event.currentTarget).get("user_id") ?? "").trim();
    setUserId(user);
    load(user);
  }

  const columns = useMemo<ColumnDef<AccountActivityEntry>[]>(() => {
    const text = (id: keyof AccountActivityEntry, label: string): ColumnDef<AccountActivityEntry> => ({
      id,
      accessorFn: (entry) => String(entry[id] ?? "-"),
      header: ({ column }) => <SortHeader column={column}>{label}</SortHeader>,
    });
    return [
      {
        accessorKey: "created_at",
        header: ({ column }) => <SortHeader column={column}>{t("activity.when")}</SortHeader>,
        cell: ({ row }) => <DateTime date={row.original.created_at} />,
      },
      text("type", t("activity.type")),
      text("user_id", t("activity.account")),
      text("actor_user_id", t("activity.doneBy")),
      text("site_id", t("activity.site")),
      text("ip_address", t("activity.ip")),
    ];
  }, [t]);

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={filter} role="search" className="flex flex-col gap-2 sm:flex-row">
        <Input name="user_id" placeholder={t("activity.filter")} aria-label={t("activity.filter")} className="sm:max-w-md" />
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {t("activity.show")}
        </Button>
      </form>
      <IdentityAlert failure={failure} />
      <DataTable columns={columns} data={page.entries} getRowId={(row) => String(row.id)} empty={t("activity.none")} />
      {page.next_cursor ? (
        <Button type="button" variant="outline" className="self-center" disabled={pending} onClick={() => load(userId, page.next_cursor ?? undefined)}>
          {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {t("activity.more")}
        </Button>
      ) : null}
    </div>
  );
}
