"use client";

import type { OrganizationClaim } from "@osthelia/id-contract";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Check, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { decideClaim } from "@/actions/identity";
import { ConfirmDialog } from "../confirm-dialog";
import { DateTime } from "../date-time";
import { SearchFilter, SelectFilter } from "../filters";
import { AccountLink } from "./account-link";
import { IdentityAlert } from "./identity-alert";
import { useIdentityAction } from "./use-identity-action";

export function ClaimsManager({ claims }: { claims: OrganizationClaim[] }) {
  const t = useTranslations("dashboard.identity");
  const [deciding, setDeciding] = useState<{ claim: OrganizationClaim; approve: boolean } | null>(null);
  const action = useIdentityAction();

  const columns = useMemo<ColumnDef<OrganizationClaim>[]>(
    () => [
      {
        id: "organization",
        accessorFn: (claim) => claim.organization.name,
        header: ({ column }) => <SortHeader column={column}>{t("claims.organization")}</SortHeader>,
      },
      {
        id: "user",
        accessorFn: (claim) => `${claim.user.name} ${claim.user.email}`,
        header: ({ column }) => <SortHeader column={column}>{t("name")}</SortHeader>,
        cell: ({ row }) => (
          <div className="flex flex-col">
            <AccountLink id={row.original.user.id}>{row.original.user.name}</AccountLink>
            <span className="text-xs text-muted-foreground">{row.original.user.email}</span>
          </div>
        ),
      },
      { accessorKey: "site", header: ({ column }) => <SortHeader column={column}>{t("claims.site")}</SortHeader>, cell: ({ row }) => row.original.site ?? "-" },
      {
        accessorKey: "proof_url",
        header: ({ column }) => <SortHeader column={column}>{t("claims.proof")}</SortHeader>,
        cell: ({ row }) => (
          <div className="flex max-w-xs flex-col">
            <a className="truncate underline active:opacity-60" href={row.original.proof_url} target="_blank" rel="noopener noreferrer">
              {row.original.proof_url}
            </a>
            <span className="text-xs whitespace-normal text-muted-foreground">{row.original.message}</span>
          </div>
        ),
      },
      {
        accessorKey: "created_at",
        header: ({ column }) => <SortHeader column={column}>{t("claims.date")}</SortHeader>,
        cell: ({ row }) => <DateTime date={row.original.created_at} />,
      },
      {
        accessorKey: "status",
        filterFn: "equalsString",
        header: ({ column }) => <SortHeader column={column}>{t("claims.status")}</SortHeader>,
        cell: ({ row }) => t(`claims.${row.original.status}`),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) =>
          row.original.status === "pending" ? (
            <div className="flex justify-end gap-1">
              {([true, false] as const).map((approve) => (
                <Button
                  key={String(approve)}
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={action.pending}
                  aria-label={t(approve ? "claims.approve" : "claims.reject")}
                  title={t(approve ? "claims.approve" : "claims.reject")}
                  onClick={() => setDeciding({ claim: row.original, approve })}
                >
                  {approve ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
                </Button>
              ))}
            </div>
          ) : null,
      },
    ],
    [t, action.pending],
  );

  const label = deciding ? t(deciding.approve ? "claims.approve" : "claims.reject") : "";
  return (
    <div className="flex flex-col gap-6">
      <IdentityAlert failure={action.failure} />
      <DataTable
        columns={columns}
        data={claims}
        getRowId={(row) => row.id}
        empty={t("claims.none")}
        toolbar={(table) => (
          <>
            <SearchFilter table={table} placeholder={t("claims.search")} />
            <SelectFilter
              table={table}
              columnId="status"
              label={t("claims.status")}
              allLabel={t("claims.allStatuses")}
              options={(["pending", "approved", "rejected"] as const).map((value) => ({ value, label: t(`claims.${value}`) }))}
            />
          </>
        )}
      />
      <ConfirmDialog
        open={!!deciding}
        title={label}
        body={deciding ? `${deciding.claim.user.name}, ${deciding.claim.organization.name}` : ""}
        confirmLabel={label}
        onCancel={() => setDeciding(null)}
        onConfirm={() => {
          if (deciding) action.run(() => decideClaim(deciding.claim.id, deciding.approve), t("claims.decided"));
          setDeciding(null);
        }}
      />
    </div>
  );
}
