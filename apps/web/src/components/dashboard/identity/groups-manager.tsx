"use client";

import { Loader2, Plus, Trash2, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { addGroupMember, createGroup, deleteGroup, listGroupMembers, removeGroupMember, type IdentityFailure, type IdentityResult } from "@/actions/identity";
import { validateGroup } from "@/lib/identity/validation";
import type { Group, GroupMember } from "@osthelia/id-contract";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { Skeleton } from "@osthelia/dashboard-ui/components/skeleton";
import { DateTime } from "../date-time";
import { DeleteDialog } from "../delete-dialog";
import { FormField } from "../form-field";
import { useServerForm } from "../use-server-form";
import { AccountForm } from "./account-form";
import { AccountLink } from "./account-link";
import { AddCard } from "./add-card";
import { IdentityAlert } from "./identity-alert";
import { useIdentityAction } from "./use-identity-action";

type GroupInput = { slug: string; description: string };

function GroupForm() {
  const t = useTranslations("dashboard.identity");
  const form = useServerForm<GroupInput, IdentityResult<unknown>>({
    initial: { slug: "", description: "" },
    validate: validateGroup,
    submit: createGroup,
    onSuccess: () => {
      toast.success(t("groups.created"));
      form.reset();
    },
  });
  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-4">
      <IdentityAlert failure={form.rejected?.ok === false ? form.rejected : null} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="group-slug" label={t("slug")} required error={form.errors.slug}>
          <Input id="group-slug" value={form.values.slug} onChange={(e) => form.set("slug", e.target.value)} aria-invalid={!!form.errors.slug} />
        </FormField>
        <FormField id="group-description" label={t("groups.description")} error={form.errors.description}>
          <Input
            id="group-description"
            value={form.values.description}
            onChange={(e) => form.set("description", e.target.value)}
            aria-invalid={!!form.errors.description}
          />
        </FormField>
      </div>
      <Button type="submit" className="self-end" disabled={form.pending}>
        {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
        {t("groups.create")}
      </Button>
    </form>
  );
}

function Members({ group }: { group: Group }) {
  const t = useTranslations("dashboard.identity");
  const [members, setMembers] = useState<GroupMember[] | null>(null);
  const [loadFailure, setLoadFailure] = useState<IdentityFailure | null>(null);
  const action = useIdentityAction();

  const load = useCallback(async () => {
    const result = await listGroupMembers(group.id);
    if (result.ok) setMembers(result.data ?? []);
    else setLoadFailure(result);
  }, [group.id]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex flex-col gap-4">
      <AccountForm
        id="member-id"
        label={t("groups.accountToAdd")}
        submitLabel={t("groups.addMember")}
        message={t("groups.memberAdded")}
        submit={(userId) => addGroupMember(group.id, userId)}
        onSaved={() => void load()}
      />
      <IdentityAlert failure={action.failure ?? loadFailure} />
      {members === null && !loadFailure ? <Skeleton className="h-10 w-full" /> : null}
      {members?.length === 0 ? <p className="text-sm text-muted-foreground">{t("groups.noMembers")}</p> : null}
      <ul className="flex flex-col divide-y divide-border">
        {members?.map((member) => (
          <li key={member.user_id} className="flex items-center justify-between gap-3 py-2">
            <div className="flex flex-col">
              <AccountLink id={member.user_id}>{member.name}</AccountLink>
              <span className="text-xs text-muted-foreground">
                {member.email} · <DateTime date={member.added_at} />
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("remove")}
              title={t("remove")}
              disabled={action.pending}
              onClick={() =>
                action.run(
                  () => removeGroupMember(group.id, member.user_id),
                  t("groups.memberRemoved"),
                  () => void load(),
                )
              }
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GroupsManager({ groups }: { groups: Group[] }) {
  const t = useTranslations("dashboard.identity");
  const [open, setOpen] = useState<Group | null>(null);
  const [deleting, setDeleting] = useState<Group | null>(null);
  const action = useIdentityAction();

  const columns = useMemo<ColumnDef<Group>[]>(
    () => [
      { accessorKey: "slug", header: ({ column }) => <SortHeader column={column}>{t("slug")}</SortHeader> },
      {
        id: "description",
        accessorFn: (group) => group.description ?? "-",
        header: ({ column }) => <SortHeader column={column}>{t("groups.description")}</SortHeader>,
      },
      { accessorKey: "member_count", header: ({ column }) => <SortHeader column={column}>{t("groups.members")}</SortHeader> },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("groups.members")}
              title={t("groups.members")}
              onClick={() => setOpen(row.original)}
            >
              <Users aria-hidden="true" />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("delete")} title={t("delete")} onClick={() => setDeleting(row.original)}>
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        ),
      },
    ],
    [t],
  );

  return (
    <div className="flex flex-col gap-6">
      <AddCard title={t("groups.create")}>
        <GroupForm />
      </AddCard>
      <IdentityAlert failure={action.failure} />
      <DataTable columns={columns} data={groups} getRowId={(row) => row.id} empty="-" />
      <Dialog open={!!open} onOpenChange={(next) => !next && setOpen(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("groups.members")}</DialogTitle>
            <DialogDescription>{open?.slug}</DialogDescription>
          </DialogHeader>
          {open ? <Members key={open.id} group={open} /> : null}
        </DialogContent>
      </Dialog>
      <DeleteDialog
        open={!!deleting}
        name={deleting?.slug ?? ""}
        pending={action.pending}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) action.run(() => deleteGroup(deleting.id), t("groups.deleted"));
          setDeleting(null);
        }}
      />
    </div>
  );
}
