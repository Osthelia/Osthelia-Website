"use client";

import { Loader2, Plus, Save, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { removeTeamMember, saveTeamMember } from "@/actions/dashboard";
import { TEAM_CATEGORIES, TEAM_ROLES, type TeamCategoryValue, type TeamRoleValue } from "@osthelia/db/options";
import { EMPTY_TEAM_MEMBER, validateTeamMember, type TeamMemberInput } from "@/lib/dashboard/validation";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Checkbox } from "@osthelia/dashboard-ui/components/checkbox";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@osthelia/dashboard-ui/components/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { AccountPicker } from "./account-picker";
import { DeleteDialog } from "./delete-dialog";
import { SearchFilter, SelectFilter } from "./filters";
import { FormAlert } from "./form-alert";
import { FormField } from "./form-field";
import { AddCard } from "./identity/add-card";
import { Logo } from "./logo";
import { RowActions } from "./row-actions";
import { useServerForm } from "./use-server-form";
import { useDeleteFailed } from "./sign-in-again";

export type TeamManagerRow = {
  userId: string;
  /** Null when the account no longer exists. */
  name: string | null;
  picture: string | null;
  category: TeamCategoryValue;
  roles: TeamRoleValue[];
};

const check = (values: TeamMemberInput) => {
  const result = validateTeamMember(values);
  return result.ok ? {} : result.errors;
};

function MemberForm({ member, onDone }: { member?: TeamManagerRow; onDone: () => void }) {
  const t = useTranslations("dashboard.team");
  const roles = useTranslations("team.roles");
  const categories = useTranslations("team.categories");
  const common = useTranslations("dashboard.common");
  const id = member?.userId ?? "new";
  const form = useServerForm<TeamMemberInput>({
    initial: member ? { userId: member.userId, category: member.category, roles: member.roles } : EMPTY_TEAM_MEMBER,
    validate: check,
    submit: (values) => saveTeamMember(!!member, values),
    onSuccess: () => {
      toast.success(member ? common("saved") : common("added"));
      form.reset(member ? undefined : EMPTY_TEAM_MEMBER);
      onDone();
    },
  });
  const { values, set, errors } = form;

  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-5">
      <FormAlert failure={form.failure} hasFieldErrors={Object.keys(errors).length > 0} />
      {member ? null : (
        <FormField id={`${id}-account`} label={t("fields.account")} hint={t("hints.account")} required error={errors.userId}>
          <AccountPicker id={`${id}-account`} value={values.userId} onChange={(userId) => set("userId", userId)} invalid={!!errors.userId} />
        </FormField>
      )}
      <FormField id={`${id}-category`} label={t("fields.category")} required error={errors.category}>
        <Select value={values.category} onValueChange={(value) => set("category", value)}>
          <SelectTrigger id={`${id}-category`} className="w-full sm:w-72" aria-invalid={!!errors.category}>
            <SelectValue placeholder={common("choose")} />
          </SelectTrigger>
          <SelectContent>
            {TEAM_CATEGORIES.map((category) => (
              <SelectItem key={category} value={category}>
                {categories(category)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <FormField id={`${id}-roles`} label={t("fields.roles")} required error={errors.roles}>
        <div id={`${id}-roles`} role="group" aria-label={t("fields.roles")} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {TEAM_ROLES.map((role) => (
            <label
              key={role}
              className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm transition hover:bg-accent active:scale-[0.98] has-[[data-state=checked]]:border-primary"
            >
              <Checkbox
                checked={values.roles.includes(role)}
                onCheckedChange={(checked) => set("roles", checked === true ? [...values.roles, role] : values.roles.filter((value) => value !== role))}
              />
              {roles(role, { gender: "other" })}
            </label>
          ))}
        </div>
      </FormField>
      <div className="flex justify-end">
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : member ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {form.pending ? common("saving") : member ? common("save") : common("add")}
        </Button>
      </div>
    </form>
  );
}

export function TeamManager({ members }: { members: TeamManagerRow[] }) {
  const t = useTranslations("dashboard.team");
  const roles = useTranslations("team.roles");
  const categories = useTranslations("team.categories");
  const common = useTranslations("dashboard.common");
  const deleteFailed = useDeleteFailed();
  const [editing, setEditing] = useState<TeamManagerRow | null>(null);
  const [deleting, setDeleting] = useState<TeamManagerRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const columns = useMemo<ColumnDef<TeamManagerRow>[]>(() => {
    const nameOf = (member: TeamManagerRow) => member.name ?? t("unknownAccount");
    return [
      {
        id: "name",
        accessorFn: nameOf,
        header: ({ column }) => <SortHeader column={column}>{t("columns.name")}</SortHeader>,
        cell: ({ row }) => (
          <span className="flex items-center gap-2 font-medium">
            <Logo name={nameOf(row.original)} src={row.original.picture} icon={UserRound} />
            {nameOf(row.original)}
          </span>
        ),
      },
      {
        accessorKey: "category",
        // Sorted in the order of the public page.
        sortingFn: (a, b) => TEAM_CATEGORIES.indexOf(a.original.category) - TEAM_CATEGORIES.indexOf(b.original.category),
        header: ({ column }) => <SortHeader column={column}>{t("columns.category")}</SortHeader>,
        cell: ({ row }) => categories(row.original.category),
        filterFn: "equalsString",
        enableGlobalFilter: false,
      },
      {
        id: "roles",
        accessorFn: (member) => member.roles,
        // Sorted by seniority rather than by translated name.
        sortingFn: (a, b) => TEAM_ROLES.indexOf(a.original.roles[0]!) - TEAM_ROLES.indexOf(b.original.roles[0]!),
        header: ({ column }) => <SortHeader column={column}>{t("columns.roles")}</SortHeader>,
        cell: ({ row }) => (
          <span className="flex flex-wrap gap-1">
            {row.original.roles.map((role) => (
              <Badge key={role} variant="secondary">
                {roles(role, { gender: "other" })}
              </Badge>
            ))}
          </span>
        ),
        filterFn: "arrIncludes",
        enableGlobalFilter: false,
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{common("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => <RowActions name={nameOf(row.original)} onEdit={() => setEditing(row.original)} onDelete={() => setDeleting(row.original)} />,
      },
    ];
  }, [t, roles, categories, common]);

  async function confirmDelete() {
    if (!deleting) return;
    setDeletePending(true);
    const result = await removeTeamMember(deleting.userId).catch(() => null);
    setDeletePending(false);
    if (result?.ok) toast.success(common("deleted"));
    else deleteFailed(result);
    setDeleting(null);
  }

  return (
    <div className="flex flex-col gap-6">
      <AddCard title={t("addTitle")}>
        <MemberForm onDone={() => {}} />
      </AddCard>

      <DataTable
        columns={columns}
        data={members}
        getRowId={(row) => row.userId}
        empty={t("empty")}
        initialSorting={[{ id: "category", desc: false }]}
        toolbar={(table) => (
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchFilter table={table} placeholder={t("searchPlaceholder")} />
            <SelectFilter
              table={table}
              columnId="category"
              label={t("columns.category")}
              allLabel={t("allCategories")}
              options={TEAM_CATEGORIES.map((value) => ({ value, label: categories(value) }))}
            />
            <SelectFilter
              table={table}
              columnId="roles"
              label={t("columns.roles")}
              allLabel={t("allRoles")}
              options={TEAM_ROLES.map((value) => ({ value, label: roles(value, { gender: "other" }) }))}
            />
          </div>
        )}
      />

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("editTitle", { name: editing?.name ?? t("unknownAccount") })}</DialogTitle>
            <DialogDescription>{common("requiredNote")}</DialogDescription>
          </DialogHeader>
          {editing ? <MemberForm key={editing.userId} member={editing} onDone={() => setEditing(null)} /> : null}
        </DialogContent>
      </Dialog>

      <DeleteDialog
        open={!!deleting}
        name={deleting ? (deleting.name ?? t("unknownAccount")) : ""}
        pending={deletePending}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
