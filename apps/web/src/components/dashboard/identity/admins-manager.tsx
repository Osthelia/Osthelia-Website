"use client";

import { UserMinus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { addAdmin, removeAdmin } from "@/actions/identity";
import type { OstheliaAdmin } from "@osthelia/id-contract";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { ConfirmDialog } from "../confirm-dialog";
import { DateTime } from "../date-time";
import { AccountForm } from "./account-form";
import { AccountLink } from "./account-link";
import { AddCard } from "./add-card";
import { IdentityAlert } from "./identity-alert";
import { useIdentityAction } from "./use-identity-action";

export function AdminsManager({ admins }: { admins: OstheliaAdmin[] }) {
  const t = useTranslations("dashboard.identity");
  const [removing, setRemoving] = useState<OstheliaAdmin | null>(null);
  const action = useIdentityAction();

  const columns = useMemo<ColumnDef<OstheliaAdmin>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => <SortHeader column={column}>{t("name")}</SortHeader>,
        cell: ({ row }) => <AccountLink id={row.original.user_id}>{row.original.name}</AccountLink>,
      },
      { accessorKey: "email", header: ({ column }) => <SortHeader column={column}>{t("email")}</SortHeader> },
      {
        accessorKey: "added_at",
        header: ({ column }) => <SortHeader column={column}>{t("admins.added")}</SortHeader>,
        cell: ({ row }) => <DateTime date={row.original.added_at} />,
      },
      {
        accessorKey: "user_id",
        header: ({ column }) => <SortHeader column={column}>{t("accountId")}</SortHeader>,
        cell: ({ row }) => <code className="font-mono text-xs">{row.original.user_id}</code>,
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("remove")} title={t("remove")} onClick={() => setRemoving(row.original)}>
              <UserMinus aria-hidden="true" />
            </Button>
          </div>
        ),
      },
    ],
    [t],
  );

  return (
    <div className="flex flex-col gap-6">
      <AddCard title={t("admins.add")}>
        <AccountForm id="admin-id" label={t("admins.accountToAdd")} submitLabel={t("admins.add")} message={t("admins.wasAdded")} submit={addAdmin} />
      </AddCard>
      <IdentityAlert failure={action.failure} />
      <DataTable columns={columns} data={admins} getRowId={(row) => row.user_id} empty={t("accounts.none")} />
      <ConfirmDialog
        open={!!removing}
        title={t("remove")}
        body={removing?.email ?? ""}
        confirmLabel={t("remove")}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) action.run(() => removeAdmin(removing.user_id), t("admins.removed"));
          setRemoving(null);
        }}
      />
    </div>
  );
}
