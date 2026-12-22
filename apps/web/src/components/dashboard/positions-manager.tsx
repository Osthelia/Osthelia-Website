"use client";

import { Loader2, Plus, Save } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { removePosition, savePosition } from "@/actions/dashboard";
import type { PositionRow } from "@osthelia/db";
import { POSITION_AREAS } from "@osthelia/db/options";
import { EMPTY_POSITION, validatePosition, type PositionInput } from "@/lib/dashboard/validation";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { FieldGroup } from "@osthelia/dashboard-ui/components/field";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@osthelia/dashboard-ui/components/select";
import { Switch } from "@osthelia/dashboard-ui/components/switch";
import { Textarea } from "@osthelia/dashboard-ui/components/textarea";
import { DeleteDialog } from "./delete-dialog";
import { SearchFilter, SelectFilter } from "./filters";
import { FormAlert } from "./form-alert";
import { FormField } from "./form-field";
import { RowActions } from "./row-actions";
import { useServerForm } from "./use-server-form";
import { useDeleteFailed } from "./sign-in-again";

const STATUSES = ["open", "closed"] as const;

const check = (values: PositionInput) => {
  const result = validatePosition(values);
  return result.ok ? {} : result.errors;
};

function toInput(row: PositionRow): PositionInput {
  return { area: row.area, isOpen: row.isOpen, title: row.title, description: row.description };
}

function PositionForm({ position, onDone }: { position?: PositionRow; onDone: () => void }) {
  const t = useTranslations("dashboard.positions");
  const common = useTranslations("dashboard.common");
  const id = position?.id ?? "new";
  const form = useServerForm<PositionInput>({
    initial: position ? toInput(position) : EMPTY_POSITION,
    validate: check,
    submit: (values) => savePosition(position?.id ?? null, values),
    onSuccess: () => {
      toast.success(position ? common("saved") : common("added"));
      form.reset(position ? undefined : EMPTY_POSITION);
      onDone();
    },
  });
  const { values, set, errors } = form;

  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-5">
      <FormAlert failure={form.failure} hasFieldErrors={Object.keys(errors).length > 0} />
      <FieldGroup className="grid gap-5 sm:grid-cols-2">
        <FormField id={`${id}-area`} label={t("fields.area")} required error={errors.area}>
          <Select value={values.area} onValueChange={(value) => set("area", value)}>
            <SelectTrigger id={`${id}-area`} className="w-full" aria-invalid={!!errors.area}>
              <SelectValue placeholder={common("choose")} />
            </SelectTrigger>
            <SelectContent>
              {POSITION_AREAS.map((area) => (
                <SelectItem key={area} value={area}>
                  {t(`areas.${area}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField id={`${id}-open`} label={t("fields.status")} hint={t("hints.status")}>
          <div className="flex h-9 items-center gap-3">
            <Switch id={`${id}-open`} checked={values.isOpen} onCheckedChange={(checked) => set("isOpen", checked)} />
            <span className="text-sm text-muted-foreground">{t(`statuses.${values.isOpen ? "open" : "closed"}`)}</span>
          </div>
        </FormField>
        <FormField id={`${id}-title`} label={t("fields.title")} required error={errors.title} className="sm:col-span-2">
          <Input id={`${id}-title`} value={values.title} onChange={(e) => set("title", e.target.value)} aria-invalid={!!errors.title} />
        </FormField>
        <FormField
          id={`${id}-description`}
          label={t("fields.description")}
          hint={t("hints.description")}
          required
          error={errors.description}
          className="sm:col-span-2"
        >
          <Textarea
            id={`${id}-description`}
            rows={8}
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
            aria-invalid={!!errors.description}
          />
        </FormField>
      </FieldGroup>
      <div className="flex justify-end">
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : position ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {form.pending ? common("saving") : position ? common("save") : common("add")}
        </Button>
      </div>
    </form>
  );
}

export function PositionsManager({ positions }: { positions: PositionRow[] }) {
  const t = useTranslations("dashboard.positions");
  const common = useTranslations("dashboard.common");
  const deleteFailed = useDeleteFailed();
  const [editing, setEditing] = useState<PositionRow | null>(null);
  const [deleting, setDeleting] = useState<PositionRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const columns = useMemo<ColumnDef<PositionRow>[]>(
    () => [
      {
        accessorKey: "title",
        header: ({ column }) => <SortHeader column={column}>{t("columns.title")}</SortHeader>,
        cell: ({ row }) => <span className="font-medium">{row.original.title}</span>,
      },
      {
        accessorKey: "area",
        header: ({ column }) => <SortHeader column={column}>{t("columns.area")}</SortHeader>,
        cell: ({ row }) => t(`areas.${row.original.area}`),
        filterFn: "equalsString",
        enableGlobalFilter: false,
      },
      {
        id: "status",
        accessorFn: (row) => (row.isOpen ? "open" : "closed"),
        header: ({ column }) => <SortHeader column={column}>{t("columns.status")}</SortHeader>,
        cell: ({ row }) => <Badge variant={row.original.isOpen ? "success" : "secondary"}>{t(`statuses.${row.original.isOpen ? "open" : "closed"}`)}</Badge>,
        filterFn: "equalsString",
        enableGlobalFilter: false,
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{common("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => <RowActions name={row.original.title} onEdit={() => setEditing(row.original)} onDelete={() => setDeleting(row.original)} />,
      },
    ],
    [t, common],
  );

  async function confirmDelete() {
    if (!deleting) return;
    setDeletePending(true);
    const result = await removePosition(deleting.id).catch(() => null);
    setDeletePending(false);
    if (result?.ok) toast.success(common("deleted"));
    else deleteFailed(result);
    setDeleting(null);
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("addTitle")}</CardTitle>
          <CardDescription>{common("requiredNote")}</CardDescription>
        </CardHeader>
        <CardContent>
          <PositionForm onDone={() => {}} />
        </CardContent>
      </Card>

      <DataTable
        columns={columns}
        data={positions}
        getRowId={(row) => row.id}
        empty={t("empty")}
        initialSorting={[{ id: "title", desc: false }]}
        toolbar={(table) => (
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchFilter table={table} placeholder={t("searchPlaceholder")} />
            <SelectFilter
              table={table}
              columnId="area"
              label={t("columns.area")}
              allLabel={t("allAreas")}
              options={POSITION_AREAS.map((value) => ({ value, label: t(`areas.${value}`) }))}
            />
            <SelectFilter
              table={table}
              columnId="status"
              label={t("columns.status")}
              allLabel={t("allStatuses")}
              options={STATUSES.map((value) => ({ value, label: t(`statuses.${value}`) }))}
            />
          </div>
        )}
      />

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("editTitle")}</DialogTitle>
            <DialogDescription>{common("requiredNote")}</DialogDescription>
          </DialogHeader>
          {editing ? <PositionForm key={editing.id} position={editing} onDone={() => setEditing(null)} /> : null}
        </DialogContent>
      </Dialog>

      <DeleteDialog open={!!deleting} name={deleting?.title ?? ""} pending={deletePending} onConfirm={confirmDelete} onCancel={() => setDeleting(null)} />
    </div>
  );
}
