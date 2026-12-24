"use client";

import { Loader2, Plus, ShieldCheck, ShieldOff, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { addAdmin, addGroupMember, removeAdmin, removeGroupMember, type IdentityResult } from "@/actions/identity";
import type { AdminUserDetail, Group } from "@osthelia/id-contract";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { ConfirmDialog } from "../confirm-dialog";
import { DateTime } from "../date-time";
import { FormField } from "../form-field";
import { SelectField } from "../select-field";
import { useServerForm } from "../use-server-form";
import { IdentityAlert } from "./identity-alert";
import { useIdentityAction } from "./use-identity-action";

type Membership = AdminUserDetail["groups"][number];

function GroupPicker({ userId, groups }: { userId: string; groups: Group[] }) {
  const t = useTranslations("dashboard.identity");
  const form = useServerForm<{ groupId: string }, IdentityResult<unknown>>({
    initial: { groupId: "" },
    validate: ({ groupId }): Record<string, "required"> => (groupId ? {} : { groupId: "required" }),
    submit: ({ groupId }) => addGroupMember(groupId, userId),
    onSuccess: () => {
      toast.success(t("account.groupAdded"));
      form.reset();
    },
  });
  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-3">
      <IdentityAlert failure={form.rejected?.ok === false ? form.rejected : null} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <FormField id="account-group" label={t("account.group")} required error={form.errors.groupId} className="flex-1">
          <SelectField
            id="account-group"
            searchable
            options={groups.map((group) => ({ value: group.id, label: group.slug, description: group.description ?? undefined }))}
            value={form.values.groupId}
            onValueChange={(value) => form.set("groupId", value)}
            invalid={!!form.errors.groupId}
          />
        </FormField>
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {t("account.addToGroup")}
        </Button>
      </div>
    </form>
  );
}

/** Admin rights and tool groups of one account. */
export function AccountRoles({ user, groups }: { user: AdminUserDetail; groups: Group[] }) {
  const t = useTranslations("dashboard.identity");
  const [confirming, setConfirming] = useState(false);
  const action = useIdentityAction();
  const adminLabel = user.osthelia_admin ? t("account.removeAdmin") : t("account.makeAdmin");
  const { run, pending } = action;

  const columns = useMemo<ColumnDef<Membership>[]>(
    () => [
      { accessorKey: "slug", header: ({ column }) => <SortHeader column={column}>{t("slug")}</SortHeader> },
      {
        accessorKey: "added_at",
        header: ({ column }) => <SortHeader column={column}>{t("admins.added")}</SortHeader>,
        cell: ({ row }) => <DateTime date={row.original.added_at} />,
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("remove")}
              title={t("remove")}
              disabled={pending}
              onClick={() => run(() => removeGroupMember(row.original.id, user.id), t("groups.memberRemoved"))}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        ),
      },
    ],
    [t, run, pending, user.id],
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("account.roles")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <IdentityAlert failure={action.failure} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Badge variant={user.osthelia_admin ? "success" : "secondary"}>{user.osthelia_admin ? t("accounts.admin") : t("accounts.user")}</Badge>
          <Button type="button" variant="outline" disabled={action.pending} onClick={() => setConfirming(true)}>
            {action.pending ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : user.osthelia_admin ? (
              <ShieldOff aria-hidden="true" />
            ) : (
              <ShieldCheck aria-hidden="true" />
            )}
            {adminLabel}
          </Button>
        </div>
        <GroupPicker userId={user.id} groups={groups.filter((group) => !user.groups.some((joined) => joined.id === group.id))} />
        <DataTable columns={columns} data={user.groups} getRowId={(row) => row.id} empty={t("account.noGroups")} />
      </CardContent>
      <ConfirmDialog
        open={confirming}
        title={adminLabel}
        body={user.email}
        confirmLabel={adminLabel}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          if (user.osthelia_admin) action.run(() => removeAdmin(user.id), t("admins.removed"));
          else action.run(() => addAdmin(user.id), t("admins.wasAdded"));
        }}
      />
    </Card>
  );
}
