"use client";

import { ExternalLink, Loader2, Plus, Save } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { removeFinanceEntry, saveFinanceEntry } from "@/actions/dashboard";
import type { FinanceEntryRow } from "@osthelia/db";
import { FINANCE_CATEGORIES, FINANCE_TYPES } from "@osthelia/db/options";
import { validateFinanceEntry, type FinanceInput } from "@/lib/dashboard/validation";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { FieldGroup } from "@osthelia/dashboard-ui/components/field";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@osthelia/dashboard-ui/components/select";
import { Textarea } from "@osthelia/dashboard-ui/components/textarea";
import { cn } from "@osthelia/dashboard-ui/lib/utils";
import { DeleteDialog } from "./delete-dialog";
import { SearchFilter, SelectFilter } from "./filters";
import { FormAlert } from "./form-alert";
import { FormField } from "./form-field";
import { formatDate, formatEuros } from "./money";
import { RowActions } from "./row-actions";
import { useServerForm } from "./use-server-form";

const EMPTY: FinanceInput = { date: "", type: "", category: "", label: "", description: "", amount: "", sourceUrl: "" };

function toInput(row: FinanceEntryRow): FinanceInput {
  return {
    date: row.date,
    type: row.type,
    category: row.category,
    label: row.label,
    description: row.description ?? "",
    amount: (row.amountCents / 100).toFixed(2),
    sourceUrl: row.sourceUrl ?? "",
  };
}

const check = (values: FinanceInput) => {
  const result = validateFinanceEntry(values);
  return result.ok ? {} : result.errors;
};

function FinanceForm({ entry, onDone }: { entry?: FinanceEntryRow; onDone: () => void }) {
  const t = useTranslations("dashboard.finance");
  const common = useTranslations("dashboard.common");
  const id = entry?.id ?? "new";
  const form = useServerForm<FinanceInput>({
    initial: entry ? toInput(entry) : EMPTY,
    validate: check,
    submit: (values) => saveFinanceEntry(entry?.id ?? null, values),
    onSuccess: () => {
      toast.success(entry ? common("saved") : common("added"));
      form.reset(entry ? undefined : EMPTY);
      onDone();
    },
  });
  const { values, set, errors } = form;

  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-5">
      <FormAlert failure={form.failure} hasFieldErrors={Object.keys(errors).length > 0} />
      <FieldGroup className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <FormField id={`${id}-date`} label={t("fields.date")} required error={errors.date}>
          <Input id={`${id}-date`} type="date" value={values.date} onChange={(e) => set("date", e.target.value)} aria-invalid={!!errors.date} />
        </FormField>
        <FormField id={`${id}-type`} label={t("fields.type")} required error={errors.type}>
          <Select value={values.type} onValueChange={(value) => set("type", value)}>
            <SelectTrigger id={`${id}-type`} className="w-full" aria-invalid={!!errors.type}>
              <SelectValue placeholder={common("choose")} />
            </SelectTrigger>
            <SelectContent>
              {FINANCE_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {t(`types.${type}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField id={`${id}-category`} label={t("fields.category")} required error={errors.category}>
          <Select value={values.category} onValueChange={(value) => set("category", value)}>
            <SelectTrigger id={`${id}-category`} className="w-full" aria-invalid={!!errors.category}>
              <SelectValue placeholder={common("choose")} />
            </SelectTrigger>
            <SelectContent>
              {FINANCE_CATEGORIES.map((category) => (
                <SelectItem key={category} value={category}>
                  {t(`categories.${category}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField id={`${id}-amount`} label={t("fields.amount")} required error={errors.amount} hint={t("hints.amount")}>
          <Input
            id={`${id}-amount`}
            inputMode="decimal"
            value={values.amount}
            onChange={(e) => set("amount", e.target.value)}
            placeholder="12,50"
            aria-invalid={!!errors.amount}
          />
        </FormField>
        <FormField id={`${id}-label`} label={t("fields.label")} required error={errors.label} className="sm:col-span-2">
          <Input id={`${id}-label`} value={values.label} onChange={(e) => set("label", e.target.value)} aria-invalid={!!errors.label} />
        </FormField>
        <FormField id={`${id}-sourceUrl`} label={t("fields.sourceUrl")} error={errors.sourceUrl} className="sm:col-span-2">
          <Input
            id={`${id}-sourceUrl`}
            value={values.sourceUrl}
            onChange={(e) => set("sourceUrl", e.target.value)}
            placeholder="https://"
            aria-invalid={!!errors.sourceUrl}
          />
        </FormField>
        <FormField id={`${id}-description`} label={t("fields.description")} error={errors.description} className="sm:col-span-2 lg:col-span-4">
          <Textarea
            id={`${id}-description`}
            rows={2}
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
            aria-invalid={!!errors.description}
          />
        </FormField>
      </FieldGroup>
      <div className="flex justify-end">
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : entry ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {form.pending ? common("saving") : entry ? common("save") : common("add")}
        </Button>
      </div>
    </form>
  );
}

export function FinanceManager({ entries }: { entries: FinanceEntryRow[] }) {
  const t = useTranslations("dashboard.finance");
  const common = useTranslations("dashboard.common");
  const locale = useLocale();
  const [editing, setEditing] = useState<FinanceEntryRow | null>(null);
  const [deleting, setDeleting] = useState<FinanceEntryRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const columns = useMemo<ColumnDef<FinanceEntryRow>[]>(
    () => [
      {
        accessorKey: "date",
        header: ({ column }) => <SortHeader column={column}>{t("columns.date")}</SortHeader>,
        cell: ({ row }) => <span className="whitespace-nowrap">{formatDate(row.original.date, locale)}</span>,
        enableGlobalFilter: false,
      },
      {
        accessorKey: "label",
        header: ({ column }) => <SortHeader column={column}>{t("columns.label")}</SortHeader>,
        cell: ({ row }) => <span className="font-medium">{row.original.label}</span>,
      },
      {
        accessorKey: "type",
        header: ({ column }) => <SortHeader column={column}>{t("columns.type")}</SortHeader>,
        cell: ({ row }) => <Badge variant={row.original.type === "income" ? "success" : "destructive"}>{t(`types.${row.original.type}`)}</Badge>,
        filterFn: "equalsString",
        enableGlobalFilter: false,
      },
      {
        accessorKey: "category",
        header: ({ column }) => <SortHeader column={column}>{t("columns.category")}</SortHeader>,
        cell: ({ row }) => t(`categories.${row.original.category}`),
        filterFn: "equalsString",
        enableGlobalFilter: false,
      },
      {
        accessorKey: "amountCents",
        header: ({ column }) => (
          <div className="flex justify-end">
            <SortHeader column={column}>{t("columns.amount")}</SortHeader>
          </div>
        ),
        cell: ({ row }) => (
          <div className={cn("text-right font-mono tabular-nums", row.original.type === "income" ? "text-emerald-700" : "text-foreground")}>
            {row.original.type === "income" ? "+" : "-"}
            {formatEuros(row.original.amountCents, locale)}
          </div>
        ),
        enableGlobalFilter: false,
      },
      {
        id: "source",
        header: () => <span className="sr-only">{t("columns.source")}</span>,
        enableSorting: false,
        cell: ({ row }) =>
          row.original.sourceUrl ? (
            <a
              href={row.original.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("openSource", { name: row.original.label })}
              className="inline-flex text-muted-foreground transition-colors hover:text-primary"
            >
              <ExternalLink className="size-4" aria-hidden="true" />
            </a>
          ) : null,
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{common("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => <RowActions name={row.original.label} onEdit={() => setEditing(row.original)} onDelete={() => setDeleting(row.original)} />,
      },
    ],
    [t, common, locale],
  );

  async function confirmDelete() {
    if (!deleting) return;
    setDeletePending(true);
    const result = await removeFinanceEntry(deleting.id).catch(() => null);
    setDeletePending(false);
    if (result?.ok) toast.success(common("deleted"));
    else toast.error(common("deleteFailed"));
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
          <FinanceForm onDone={() => {}} />
        </CardContent>
      </Card>

      <DataTable
        columns={columns}
        data={entries}
        getRowId={(row) => row.id}
        empty={t("empty")}
        initialSorting={[{ id: "date", desc: true }]}
        toolbar={(table) => (
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchFilter table={table} placeholder={t("searchPlaceholder")} />
            <SelectFilter
              table={table}
              columnId="type"
              label={t("columns.type")}
              allLabel={t("allTypes")}
              options={FINANCE_TYPES.map((value) => ({ value, label: t(`types.${value}`) }))}
            />
            <SelectFilter
              table={table}
              columnId="category"
              label={t("columns.category")}
              allLabel={t("allCategories")}
              options={FINANCE_CATEGORIES.map((value) => ({ value, label: t(`categories.${value}`) }))}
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
          {editing ? <FinanceForm key={editing.id} entry={editing} onDone={() => setEditing(null)} /> : null}
        </DialogContent>
      </Dialog>

      <DeleteDialog open={!!deleting} name={deleting?.label ?? ""} pending={deletePending} onConfirm={confirmDelete} onCancel={() => setDeleting(null)} />
    </div>
  );
}
