"use client";

import { Loader2, Plus, Save } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { removeCarbonInvoice, saveCarbonInvoice } from "@/actions/dashboard";
import type { CarbonInvoiceRow } from "@osthelia/db";
import { CARBON_CATEGORIES, CARBON_SOURCES } from "@osthelia/db/options";
import { EMPTY_CARBON_INVOICE, validateCarbonInvoice, type CarbonInvoiceInput } from "@/lib/dashboard/validation";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { FieldGroup } from "@osthelia/dashboard-ui/components/field";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { DeleteDialog } from "./delete-dialog";
import { EnumSelect } from "./enum-select";
import { SelectFilter } from "./filters";
import { FormAlert } from "./form-alert";
import { FormField } from "./form-field";
import { RowActions } from "./row-actions";
import { useServerForm } from "./use-server-form";
import { useDeleteFailed } from "./sign-in-again";

const check = (values: CarbonInvoiceInput) => {
  const result = validateCarbonInvoice(values);
  return result.ok ? {} : result.errors;
};

function toInput(row: CarbonInvoiceRow): CarbonInvoiceInput {
  return { source: row.source, category: row.category, label: row.label, periodFrom: row.periodFrom, periodTo: row.periodTo, kilograms: String(row.kilograms) };
}

function InvoiceForm({ invoice, onDone }: { invoice?: CarbonInvoiceRow; onDone: () => void }) {
  const t = useTranslations("dashboard.carbon");
  const common = useTranslations("dashboard.common");
  const id = `invoice-${invoice?.id ?? "new"}`;
  const form = useServerForm<CarbonInvoiceInput>({
    initial: invoice ? toInput(invoice) : EMPTY_CARBON_INVOICE,
    validate: check,
    submit: (values) => saveCarbonInvoice(invoice?.id ?? null, values),
    onSuccess: () => {
      toast.success(invoice ? common("saved") : common("added"));
      form.reset(invoice ? undefined : EMPTY_CARBON_INVOICE);
      onDone();
    },
  });
  const { values, set, errors } = form;
  const input = (key: "label" | "periodFrom" | "periodTo" | "kilograms", type = "text") => (
    <Input
      id={`${id}-${key}`}
      type={type}
      inputMode={key === "kilograms" ? "decimal" : undefined}
      value={values[key]}
      onChange={(e) => set(key, e.target.value)}
      aria-invalid={!!errors[key]}
    />
  );

  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-5">
      <FormAlert failure={form.failure} hasFieldErrors={Object.keys(errors).length > 0} />
      <FieldGroup className="grid gap-5 sm:grid-cols-2">
        <FormField id={`${id}-source`} label={t("fields.source")} required error={errors.source}>
          <EnumSelect
            id={`${id}-source`}
            value={values.source}
            onChange={(value) => set("source", value)}
            options={CARBON_SOURCES.map((value) => ({ value, label: t(`sources.${value}`) }))}
            invalid={!!errors.source}
          />
        </FormField>
        <FormField id={`${id}-category`} label={t("fields.category")} required error={errors.category}>
          <EnumSelect
            id={`${id}-category`}
            value={values.category}
            onChange={(value) => set("category", value)}
            options={CARBON_CATEGORIES.map((value) => ({ value, label: t(`categories.${value}`) }))}
            invalid={!!errors.category}
          />
        </FormField>
        <FormField id={`${id}-label`} label={t("fields.label")} required error={errors.label}>
          {input("label")}
        </FormField>
        <FormField id={`${id}-periodFrom`} label={t("fields.periodFrom")} required error={errors.periodFrom}>
          {input("periodFrom", "date")}
        </FormField>
        <FormField id={`${id}-periodTo`} label={t("fields.periodTo")} required error={errors.periodTo}>
          {input("periodTo", "date")}
        </FormField>
        <FormField id={`${id}-kilograms`} label={t("fields.kilograms")} required error={errors.kilograms}>
          {input("kilograms")}
        </FormField>
      </FieldGroup>
      <div className="flex justify-end">
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : invoice ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {form.pending ? common("saving") : invoice ? common("save") : common("add")}
        </Button>
      </div>
    </form>
  );
}

export function CarbonInvoices({ invoices }: { invoices: CarbonInvoiceRow[] }) {
  const t = useTranslations("dashboard.carbon");
  const common = useTranslations("dashboard.common");
  const deleteFailed = useDeleteFailed();
  const format = useFormatter();
  const [editing, setEditing] = useState<CarbonInvoiceRow | null>(null);
  const [deleting, setDeleting] = useState<CarbonInvoiceRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const columns = useMemo<ColumnDef<CarbonInvoiceRow>[]>(() => {
    const sortable = (key: string): ColumnDef<CarbonInvoiceRow>["header"] =>
      function Header({ column }) {
        return <SortHeader column={column}>{t(`columns.${key}`)}</SortHeader>;
      };
    return [
      { accessorKey: "label", header: sortable("label") },
      { accessorKey: "source", header: sortable("source"), cell: ({ row }) => t(`sources.${row.original.source}`), filterFn: "equalsString" },
      { accessorKey: "category", header: sortable("category"), cell: ({ row }) => t(`categories.${row.original.category}`) },
      { accessorKey: "periodFrom", header: sortable("periodFrom") },
      { accessorKey: "periodTo", header: sortable("periodTo") },
      {
        accessorKey: "kilograms",
        header: sortable("total"),
        cell: ({ row }) => t("kilograms", { value: format.number(row.original.kilograms, { maximumFractionDigits: 3 }) }),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{common("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => <RowActions name={row.original.label} onEdit={() => setEditing(row.original)} onDelete={() => setDeleting(row.original)} />,
      },
    ];
  }, [t, common, format]);

  async function confirmDelete() {
    if (!deleting) return;
    setDeletePending(true);
    const result = await removeCarbonInvoice(deleting.id).catch(() => null);
    setDeletePending(false);
    if (result?.ok) toast.success(common("deleted"));
    else deleteFailed(result);
    setDeleting(null);
  }

  return (
    <section className="flex flex-col gap-3">
      <Card>
        <CardHeader>
          <CardTitle>{t("addInvoiceTitle")}</CardTitle>
          <CardDescription>
            {t("invoiceLead")} {common("requiredNote")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <InvoiceForm onDone={() => {}} />
        </CardContent>
      </Card>
      <DataTable
        columns={columns}
        data={invoices}
        getRowId={(row) => row.id}
        empty={t("emptyInvoices")}
        initialSorting={[{ id: "periodFrom", desc: true }]}
        toolbar={(table) => (
          <SelectFilter
            table={table}
            columnId="source"
            label={t("columns.source")}
            allLabel={t("allSources")}
            options={CARBON_SOURCES.map((value) => ({ value, label: t(`sources.${value}`) }))}
          />
        )}
      />

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("editInvoiceTitle")}</DialogTitle>
            <DialogDescription>{common("requiredNote")}</DialogDescription>
          </DialogHeader>
          {editing ? <InvoiceForm key={editing.id} invoice={editing} onDone={() => setEditing(null)} /> : null}
        </DialogContent>
      </Dialog>

      <DeleteDialog open={!!deleting} name={deleting?.label ?? ""} pending={deletePending} onConfirm={confirmDelete} onCancel={() => setDeleting(null)} />
    </section>
  );
}
