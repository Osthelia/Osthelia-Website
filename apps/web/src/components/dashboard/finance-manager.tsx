"use client";

import { ExternalLink, FileText, Loader2, Plus, Save, TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { removeFinanceEntry, saveFinanceEntry } from "@/actions/dashboard";
import type { FinanceEntryRow, PartyRow } from "@osthelia/db";
import {
  ACCOUNT_BALANCE_METHOD,
  FINANCE_CATEGORIES,
  FINANCE_PROJECTS,
  FINANCE_TYPES,
  FOREIGN_CURRENCIES,
  PAYMENT_METHODS,
  REIMBURSEMENT_STATUSES,
} from "@osthelia/db/options";
import { formatPieceNumber } from "@/lib/finance";
import type { Detection } from "@/lib/receipts/detect";
import { EMPTY_FINANCE, validateFinanceEntry, type FinanceInput } from "@/lib/dashboard/validation";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { Textarea } from "@osthelia/dashboard-ui/components/textarea";
import { cn } from "@osthelia/dashboard-ui/lib/utils";
import { DeleteDialog } from "./delete-dialog";
import { EnumSelect } from "./enum-select";
import { SearchFilter, SelectFilter } from "./filters";
import { FormAlert } from "./form-alert";
import { FormField, FormSection } from "./form-field";
import { formatDate, formatEuros } from "./money";
import { PartySelect } from "./party-select";
import { EMPTY_RECEIPT, ReceiptField, type ReceiptDraft } from "./receipt-field";
import { RowActions } from "./row-actions";
import { useServerForm } from "./use-server-form";
import { useDeleteFailed } from "./sign-in-again";

export type FinanceListItem = FinanceEntryRow & { partyName: string | null };

const toCents = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));

function toInput(row: FinanceEntryRow): FinanceInput {
  return {
    date: row.date,
    type: row.type,
    category: row.category,
    label: row.label,
    description: row.description ?? "",
    amount: toCents(row.amountCents),
    partyId: row.partyId ?? "",
    counterpartyName: row.counterpartyName ?? "",
    paymentMethod: row.paymentMethod ?? "",
    project: row.project ?? "association",
    documentNumber: row.documentNumber ?? "",
    documentDate: row.documentDate ?? "",
    vat: toCents(row.vatCents),
    originalCurrency: row.originalCurrency ?? "",
    originalAmount: toCents(row.originalAmountCents),
    advancedBy: row.advancedBy ?? "",
    reimbursementStatus: row.reimbursementStatus,
    taxReceiptNumber: row.taxReceiptNumber ?? "",
  };
}

function FinanceForm({ entry, parties, onDone }: { entry?: FinanceListItem; parties: PartyRow[]; onDone: () => void }) {
  const t = useTranslations("dashboard.finance");
  const common = useTranslations("dashboard.common");
  const id = entry?.id ?? "new";
  const [receipt, setReceipt] = useState<ReceiptDraft>(EMPTY_RECEIPT);
  const hasStoredReceipt = !!entry?.receiptFileId && !!entry.receiptPublicFileId;

  const form = useServerForm<FinanceInput>({
    initial: entry ? toInput(entry) : EMPTY_FINANCE,
    validate: (values) => {
      const result = validateFinanceEntry(values);
      const errors = result.ok ? {} : { ...result.errors };
      // The same receipt rules as the server: a file is needed, and it must come with its anonymized copy.
      if (receipt.original && !receipt.anonymized) errors.receipt = "notAnonymized";
      else if (!receipt.original && !hasStoredReceipt) errors.receipt = "required";
      return errors;
    },
    submit: (values) => {
      const body = new FormData();
      body.set("data", JSON.stringify(values));
      if (receipt.original && receipt.anonymized) {
        body.set("receipt", receipt.original);
        body.set("publicReceipt", new File([receipt.anonymized], "public-receipt.jpg", { type: receipt.anonymized.type }));
      }
      return saveFinanceEntry(entry?.id ?? null, body);
    },
    onSuccess: () => {
      toast.success(entry ? common("saved") : common("added"));
      form.reset(entry ? undefined : EMPTY_FINANCE);
      setReceipt(EMPTY_RECEIPT);
      onDone();
    },
  });
  const { values, set, errors } = form;
  /** A scan only fills what is still empty, what was typed stays. */
  function fillFromScan(found: Detection[]) {
    for (const { field, value } of found) {
      if (field === "partyId" ? values.partyId || values.counterpartyName || values.type === "income" : values[field]) continue;
      set(field, value);
    }
  }
  const isExpense = values.type === "expense";
  const isIncome = values.type === "income";
  const options = (list: readonly string[], group: string) => list.map((value) => ({ value, label: (t as (key: string) => string)(`${group}.${value}`) }));

  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-7">
      <FormAlert failure={form.failure} hasFieldErrors={Object.keys(errors).length > 0} />

      <FormSection title={t("sections.entry")}>
        <FormField id={`${id}-date`} label={t("fields.date")} required error={errors.date} hint={t("hints.date")}>
          <Input id={`${id}-date`} type="date" value={values.date} onChange={(e) => set("date", e.target.value)} aria-invalid={!!errors.date} />
        </FormField>
        <FormField id={`${id}-type`} label={t("fields.type")} required error={errors.type}>
          <EnumSelect
            id={`${id}-type`}
            value={values.type}
            onChange={(value) => set("type", value)}
            options={options(FINANCE_TYPES, "types")}
            invalid={!!errors.type}
          />
        </FormField>
        <FormField id={`${id}-category`} label={t("fields.category")} required error={errors.category}>
          <EnumSelect
            id={`${id}-category`}
            value={values.category}
            onChange={(value) => set("category", value)}
            options={options(FINANCE_CATEGORIES, "categories")}
            invalid={!!errors.category}
          />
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
        <FormField id={`${id}-description`} label={t("fields.description")} error={errors.description} className="sm:col-span-2">
          <Textarea
            id={`${id}-description`}
            rows={2}
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
            aria-invalid={!!errors.description}
          />
        </FormField>
      </FormSection>

      <FormSection title={t("sections.payment")}>
        <FormField
          id={`${id}-party`}
          label={isIncome ? t("fields.donor") : isExpense ? t("fields.provider") : t("fields.party")}
          required
          error={errors.partyId}
          hint={t("hints.party")}
          className="sm:col-span-2"
        >
          <PartySelect
            key={values.type}
            id={`${id}-party`}
            parties={parties}
            kind={isIncome ? "donor" : isExpense ? "provider" : ""}
            partyId={values.partyId}
            counterpartyName={values.counterpartyName}
            onChange={(next) => {
              set("partyId", next.partyId);
              set("counterpartyName", next.counterpartyName);
            }}
            invalid={!!errors.partyId}
          />
        </FormField>
        <FormField
          id={`${id}-paymentMethod`}
          label={t("fields.paymentMethod")}
          required
          error={errors.paymentMethod}
          hint={values.paymentMethod === ACCOUNT_BALANCE_METHOD ? t("hints.paymentMethod") : undefined}
        >
          <EnumSelect
            id={`${id}-paymentMethod`}
            value={values.paymentMethod}
            onChange={(value) => set("paymentMethod", value)}
            options={options(PAYMENT_METHODS, "paymentMethods")}
            invalid={!!errors.paymentMethod}
          />
        </FormField>
        <FormField id={`${id}-project`} label={t("fields.project")} required error={errors.project}>
          <EnumSelect
            id={`${id}-project`}
            value={values.project}
            onChange={(value) => set("project", value)}
            options={options(FINANCE_PROJECTS, "projects")}
            invalid={!!errors.project}
          />
        </FormField>
      </FormSection>

      <FormSection title={t("sections.receipt")}>
        <FormField
          id={`${id}-receipt`}
          label={t("fields.receipt")}
          required
          error={errors.receipt}
          hint={t("hints.receipt")}
          className="sm:col-span-2 lg:col-span-4"
        >
          <ReceiptField
            id={`${id}-receipt`}
            value={receipt}
            onChange={setReceipt}
            stored={hasStoredReceipt && entry ? { entryId: entry.id, name: entry.receiptName ?? t("receipt.stored") } : null}
            invalid={!!errors.receipt}
            form={{ values, set, parties }}
            onDetected={fillFromScan}
          />
        </FormField>
        <FormField id={`${id}-documentNumber`} label={t("fields.documentNumber")} error={errors.documentNumber} hint={t("hints.documentNumber")}>
          <Input
            id={`${id}-documentNumber`}
            value={values.documentNumber}
            onChange={(e) => set("documentNumber", e.target.value)}
            aria-invalid={!!errors.documentNumber}
          />
        </FormField>
        <FormField id={`${id}-documentDate`} label={t("fields.documentDate")} error={errors.documentDate} hint={t("hints.documentDate")}>
          <Input
            id={`${id}-documentDate`}
            type="date"
            value={values.documentDate}
            onChange={(e) => set("documentDate", e.target.value)}
            aria-invalid={!!errors.documentDate}
          />
        </FormField>
      </FormSection>

      <FormSection title={t("sections.accounting")}>
        <FormField id={`${id}-vat`} label={t("fields.vat")} error={errors.vat} hint={t("hints.vat")}>
          <Input
            id={`${id}-vat`}
            inputMode="decimal"
            value={values.vat}
            onChange={(e) => set("vat", e.target.value)}
            placeholder="2,10"
            aria-invalid={!!errors.vat}
          />
        </FormField>
        <FormField id={`${id}-originalCurrency`} label={t("fields.originalCurrency")} error={errors.originalCurrency} hint={t("hints.originalCurrency")}>
          <EnumSelect
            id={`${id}-originalCurrency`}
            value={values.originalCurrency}
            onChange={(value) => set("originalCurrency", value)}
            options={FOREIGN_CURRENCIES.map((value) => ({ value, label: value }))}
            clearLabel={t("noCurrency")}
            invalid={!!errors.originalCurrency}
          />
        </FormField>
        <FormField id={`${id}-originalAmount`} label={t("fields.originalAmount")} error={errors.originalAmount}>
          <Input
            id={`${id}-originalAmount`}
            inputMode="decimal"
            value={values.originalAmount}
            onChange={(e) => set("originalAmount", e.target.value)}
            aria-invalid={!!errors.originalAmount}
          />
        </FormField>
        {isExpense ? (
          <>
            <FormField id={`${id}-advancedBy`} label={t("fields.advancedBy")} error={errors.advancedBy} hint={t("hints.advancedBy")}>
              <Input id={`${id}-advancedBy`} value={values.advancedBy} onChange={(e) => set("advancedBy", e.target.value)} aria-invalid={!!errors.advancedBy} />
            </FormField>
            <FormField id={`${id}-reimbursementStatus`} label={t("fields.reimbursementStatus")} error={errors.reimbursementStatus}>
              <EnumSelect
                id={`${id}-reimbursementStatus`}
                value={values.reimbursementStatus}
                onChange={(value) => set("reimbursementStatus", value)}
                options={options(REIMBURSEMENT_STATUSES, "reimbursement")}
                invalid={!!errors.reimbursementStatus}
              />
            </FormField>
          </>
        ) : null}
        {isIncome ? (
          <FormField id={`${id}-taxReceiptNumber`} label={t("fields.taxReceiptNumber")} error={errors.taxReceiptNumber} hint={t("hints.taxReceiptNumber")}>
            <Input
              id={`${id}-taxReceiptNumber`}
              value={values.taxReceiptNumber}
              onChange={(e) => set("taxReceiptNumber", e.target.value)}
              aria-invalid={!!errors.taxReceiptNumber}
            />
          </FormField>
        ) : null}
      </FormSection>

      <div className="flex justify-end">
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : entry ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {form.pending ? common("saving") : entry ? common("save") : common("add")}
        </Button>
      </div>
    </form>
  );
}

export function FinanceManager({ entries, parties }: { entries: FinanceListItem[]; parties: PartyRow[] }) {
  const t = useTranslations("dashboard.finance");
  const common = useTranslations("dashboard.common");
  const deleteFailed = useDeleteFailed();
  const locale = useLocale();
  const [editing, setEditing] = useState<FinanceListItem | null>(null);
  const [deleting, setDeleting] = useState<FinanceListItem | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const columns = useMemo<ColumnDef<FinanceListItem>[]>(
    () => [
      {
        accessorKey: "date",
        header: ({ column }) => <SortHeader column={column}>{t("columns.date")}</SortHeader>,
        cell: ({ row }) => <span className="whitespace-nowrap">{formatDate(row.original.date, locale)}</span>,
        enableGlobalFilter: false,
      },
      {
        id: "pieceNumber",
        accessorFn: (row) => formatPieceNumber(row.pieceYear, row.pieceSeq) ?? "",
        header: ({ column }) => <SortHeader column={column}>{t("columns.pieceNumber")}</SortHeader>,
        cell: ({ row }) => (
          <span className="font-mono text-xs whitespace-nowrap">{formatPieceNumber(row.original.pieceYear, row.original.pieceSeq) ?? "-"}</span>
        ),
      },
      {
        accessorKey: "label",
        header: ({ column }) => <SortHeader column={column}>{t("columns.label")}</SortHeader>,
        cell: ({ row }) => <span className="font-medium">{row.original.label}</span>,
      },
      {
        id: "counterparty",
        accessorFn: (row) => row.partyName ?? row.counterpartyName ?? "",
        header: ({ column }) => <SortHeader column={column}>{t("columns.counterparty")}</SortHeader>,
        cell: ({ row }) => row.original.partyName ?? row.original.counterpartyName ?? "-",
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
        accessorKey: "paymentMethod",
        header: ({ column }) => <SortHeader column={column}>{t("columns.paymentMethod")}</SortHeader>,
        cell: ({ row }) => (row.original.paymentMethod ? t(`paymentMethods.${row.original.paymentMethod}`) : "-"),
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
          <div
            className={cn(
              "text-right font-mono tabular-nums",
              row.original.paymentMethod === ACCOUNT_BALANCE_METHOD
                ? "text-muted-foreground"
                : row.original.type === "income"
                  ? "text-emerald-700"
                  : "text-foreground",
            )}
          >
            {row.original.type === "income" ? "+" : "-"}
            {formatEuros(row.original.amountCents, locale)}
          </div>
        ),
        enableGlobalFilter: false,
      },
      {
        id: "receipt",
        header: () => <span className="sr-only">{t("columns.receipt")}</span>,
        enableSorting: false,
        cell: ({ row }) => {
          const { id, label, receiptFileId, sourceUrl } = row.original;
          const href = receiptFileId ? `/api/dashboard/receipts/${id}` : sourceUrl;
          if (!href)
            return (
              <Badge variant="warning">
                <TriangleAlert aria-hidden="true" />
                {t("receipt.missing")}
              </Badge>
            );
          return (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("openReceipt", { name: label })}
              className="inline-flex text-muted-foreground transition-colors hover:text-primary"
            >
              {receiptFileId ? <FileText className="size-4" aria-hidden="true" /> : <ExternalLink className="size-4" aria-hidden="true" />}
            </a>
          );
        },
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
          <FinanceForm parties={parties} onDone={() => {}} />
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
            <SelectFilter
              table={table}
              columnId="paymentMethod"
              label={t("columns.paymentMethod")}
              allLabel={t("allPaymentMethods")}
              options={PAYMENT_METHODS.map((value) => ({ value, label: t(`paymentMethods.${value}`) }))}
            />
          </div>
        )}
      />

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{t("editTitle")}</DialogTitle>
            <DialogDescription>{common("requiredNote")}</DialogDescription>
          </DialogHeader>
          {editing ? <FinanceForm key={editing.id} entry={editing} parties={parties} onDone={() => setEditing(null)} /> : null}
        </DialogContent>
      </Dialog>

      <DeleteDialog open={!!deleting} name={deleting?.label ?? ""} pending={deletePending} onConfirm={confirmDelete} onCancel={() => setDeleting(null)} />
    </div>
  );
}
