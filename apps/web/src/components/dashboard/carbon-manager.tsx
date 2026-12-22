"use client";

import { CircleAlert, Loader2, Plus, Save } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { removeCarbonFactor, saveCarbonFactor } from "@/actions/dashboard";
import type { CarbonActionRow, CarbonFactorRow, CarbonInvoiceRow, CarbonMilestoneRow } from "@osthelia/db";
import { CARBON_METRICS, CARBON_SOURCES } from "@osthelia/db/options";
import { readErrorCode } from "@/lib/carbon/errors";
import type { MissingFactor, ReportRow } from "@/lib/carbon/report";
import { EMPTY_CARBON_FACTOR, validateCarbonFactor, type CarbonFactorInput } from "@/lib/dashboard/validation";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { FieldGroup } from "@osthelia/dashboard-ui/components/field";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { CarbonActions } from "./carbon-actions";
import { CarbonMilestones } from "./carbon-milestones";
import { CarbonInvoices } from "./carbon-invoices";
import { DateTime } from "./date-time";
import { DeleteDialog } from "./delete-dialog";
import { EnumSelect } from "./enum-select";
import { SelectFilter } from "./filters";
import { FormAlert } from "./form-alert";
import { FormField } from "./form-field";
import { RowActions } from "./row-actions";
import { useServerForm } from "./use-server-form";
import { useDeleteFailed } from "./sign-in-again";

export type CollectorStatus = { name: string; configured: boolean; coveredUntil: Date | null; lastRunAt: Date | null; error: string | null };

type AnnualRow = { year: string; grams: number; providerGrams: number };

const FACTOR_METRICS = CARBON_METRICS.filter((metric) => metric !== "co2_g" && metric !== "instance_hour");

const check = (values: CarbonFactorInput) => {
  const result = validateCarbonFactor(values);
  return result.ok ? {} : result.errors;
};

function toInput(row: CarbonFactorRow): CarbonFactorInput {
  return { source: row.source ?? "", metric: row.metric, grams: String(row.grams), validFrom: row.validFrom, reference: row.reference };
}

function FactorForm({ factor, onDone }: { factor?: CarbonFactorRow; onDone: () => void }) {
  const t = useTranslations("dashboard.carbon");
  const common = useTranslations("dashboard.common");
  const id = factor?.id ?? "new";
  const form = useServerForm<CarbonFactorInput>({
    initial: factor ? toInput(factor) : EMPTY_CARBON_FACTOR,
    validate: check,
    submit: (values) => saveCarbonFactor(factor?.id ?? null, values),
    onSuccess: () => {
      toast.success(factor ? common("saved") : common("added"));
      form.reset(factor ? undefined : EMPTY_CARBON_FACTOR);
      onDone();
    },
  });
  const { values, set, errors } = form;

  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-5">
      <FormAlert failure={form.failure} hasFieldErrors={Object.keys(errors).length > 0} />
      <FieldGroup className="grid gap-5 sm:grid-cols-2">
        <FormField id={`${id}-source`} label={t("fields.source")} hint={t("hints.source")} error={errors.source}>
          <EnumSelect
            id={`${id}-source`}
            value={values.source}
            onChange={(value) => set("source", value)}
            clearLabel={t("anySource")}
            options={CARBON_SOURCES.map((value) => ({ value, label: t(`sources.${value}`) }))}
            invalid={!!errors.source}
          />
        </FormField>
        <FormField id={`${id}-metric`} label={t("fields.metric")} required error={errors.metric}>
          <EnumSelect
            id={`${id}-metric`}
            value={values.metric}
            onChange={(value) => set("metric", value)}
            options={FACTOR_METRICS.map((value) => ({ value, label: t(`metrics.${value}`) }))}
            invalid={!!errors.metric}
          />
        </FormField>
        <FormField id={`${id}-grams`} label={t("fields.grams")} hint={t("hints.grams")} required error={errors.grams}>
          <Input id={`${id}-grams`} inputMode="decimal" value={values.grams} onChange={(e) => set("grams", e.target.value)} aria-invalid={!!errors.grams} />
        </FormField>
        <FormField id={`${id}-from`} label={t("fields.validFrom")} required error={errors.validFrom}>
          <Input id={`${id}-from`} type="date" value={values.validFrom} onChange={(e) => set("validFrom", e.target.value)} aria-invalid={!!errors.validFrom} />
        </FormField>
        <FormField id={`${id}-reference`} label={t("fields.reference")} required error={errors.reference} className="sm:col-span-2">
          <Input id={`${id}-reference`} value={values.reference} onChange={(e) => set("reference", e.target.value)} aria-invalid={!!errors.reference} />
        </FormField>
      </FieldGroup>
      <div className="flex justify-end">
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : factor ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {form.pending ? common("saving") : factor ? common("save") : common("add")}
        </Button>
      </div>
    </form>
  );
}

type Props = {
  rows: ReportRow[];
  missing: MissingFactor[];
  factors: CarbonFactorRow[];
  invoices: CarbonInvoiceRow[];
  actions: CarbonActionRow[];
  collectors: CollectorStatus[];
  milestones: CarbonMilestoneRow[];
};

export function CarbonManager({ rows, missing, factors, invoices, actions, collectors, milestones }: Props) {
  const t = useTranslations("dashboard.carbon");
  const common = useTranslations("dashboard.common");
  const deleteFailed = useDeleteFailed();
  const format = useFormatter();
  const [editing, setEditing] = useState<CarbonFactorRow | null>(null);
  const [deleting, setDeleting] = useState<CarbonFactorRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const years = useMemo(
    () =>
      [...new Set(rows.map((row) => row.month.slice(0, 4)))]
        .sort()
        .reverse()
        .map((year) => {
          const ofYear = rows.filter((row) => row.month.startsWith(year));
          return {
            year,
            grams: ofYear.reduce((total, row) => total + row.grams, 0),
            providerGrams: ofYear.reduce((total, row) => total + row.providerGrams, 0),
          };
        }),
    [rows],
  );

  const columns = useMemo(() => {
    const kilograms = (grams: number) => (
      <span className="tabular-nums">{t("kilograms", { value: format.number(grams / 1000, { maximumFractionDigits: 2 }) })}</span>
    );
    const moment = (date: Date | null) => (date ? <DateTime date={date} /> : "-");
    const sortable = <T,>(key: string): ColumnDef<T>["header"] =>
      function Header({ column }) {
        return <SortHeader column={column}>{t(`columns.${key}`)}</SortHeader>;
      };

    const annual: ColumnDef<AnnualRow>[] = [
      { accessorKey: "year", header: sortable<AnnualRow>("year") },
      { accessorKey: "grams", header: sortable<AnnualRow>("total"), cell: ({ row }) => kilograms(row.original.grams) },
      { accessorKey: "providerGrams", header: sortable<AnnualRow>("provider"), cell: ({ row }) => kilograms(row.original.providerGrams) },
    ];
    const monthly: ColumnDef<ReportRow>[] = [
      { accessorKey: "month", header: sortable<ReportRow>("month") },
      { id: "year", accessorFn: (row) => row.month.slice(0, 4), header: sortable<ReportRow>("year"), filterFn: "equalsString" },
      { accessorKey: "source", header: sortable<ReportRow>("source"), cell: ({ row }) => t(`sources.${row.original.source}`), filterFn: "equalsString" },
      { accessorKey: "grams", header: sortable<ReportRow>("total"), cell: ({ row }) => kilograms(row.original.grams) },
      { accessorKey: "providerGrams", header: sortable<ReportRow>("provider"), cell: ({ row }) => kilograms(row.original.providerGrams) },
    ];
    const status: ColumnDef<CollectorStatus>[] = [
      { accessorKey: "name", header: sortable<CollectorStatus>("collector"), cell: ({ row }) => t(`collectors.${row.original.name}`) },
      {
        id: "state",
        accessorFn: (row) => (!row.configured ? "off" : row.error ? "error" : row.lastRunAt ? "ok" : "waiting"),
        header: sortable<CollectorStatus>("state"),
        cell: ({ row, getValue }) => {
          const state = getValue<"off" | "error" | "ok" | "waiting">();
          return (
            <div className="flex flex-col items-start gap-1">
              <Badge variant={state === "ok" ? "success" : "secondary"} className={state === "error" ? "text-destructive" : undefined}>
                {t(`states.${state}`)}
              </Badge>
              {row.original.error ? (
                <span className="text-xs whitespace-normal text-destructive">
                  {t(`errors.${readErrorCode(row.original.error).key}`, { status: readErrorCode(row.original.error).status })}
                </span>
              ) : null}
            </div>
          );
        },
      },
      { accessorKey: "coveredUntil", header: sortable<CollectorStatus>("coveredUntil"), cell: ({ row }) => moment(row.original.coveredUntil) },
      { accessorKey: "lastRunAt", header: sortable<CollectorStatus>("lastRun"), cell: ({ row }) => moment(row.original.lastRunAt) },
    ];
    const factorColumns: ColumnDef<CarbonFactorRow>[] = [
      {
        id: "source",
        accessorFn: (row) => row.source ?? "any",
        header: sortable<CarbonFactorRow>("source"),
        cell: ({ row }) => (row.original.source ? t(`sources.${row.original.source}`) : t("anySource")),
        filterFn: "equalsString",
      },
      { accessorKey: "metric", header: sortable<CarbonFactorRow>("metric"), cell: ({ row }) => t(`metrics.${row.original.metric}`), filterFn: "equalsString" },
      {
        accessorKey: "grams",
        header: sortable<CarbonFactorRow>("grams"),
        cell: ({ row }) => <span className="tabular-nums">{format.number(row.original.grams, { maximumFractionDigits: 6 })}</span>,
      },
      { accessorKey: "validFrom", header: sortable<CarbonFactorRow>("validFrom") },
      {
        accessorKey: "reference",
        header: sortable<CarbonFactorRow>("reference"),
        cell: ({ row }) => <span className="block min-w-48 whitespace-normal">{row.original.reference}</span>,
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{common("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <RowActions name={t(`metrics.${row.original.metric}`)} onEdit={() => setEditing(row.original)} onDelete={() => setDeleting(row.original)} />
        ),
      },
    ];
    return { annual, monthly, status, factors: factorColumns };
  }, [t, common, format]);

  async function confirmDelete() {
    if (!deleting) return;
    setDeletePending(true);
    const result = await removeCarbonFactor(deleting.id).catch(() => null);
    setDeletePending(false);
    if (result?.ok) toast.success(common("deleted"));
    else deleteFailed(result);
    setDeleting(null);
  }

  const sourceOptions = CARBON_SOURCES.map((value) => ({ value, label: t(`sources.${value}`) }));

  return (
    <div className="flex flex-col gap-8">
      {missing.length > 0 ? (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t("missing", { list: missing.map((m) => `${t(`sources.${m.source}`)} (${t(`metrics.${m.metric}`)})`).join(", ") })}
        </div>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("annualTitle")}</h2>
        <DataTable columns={columns.annual} data={years} getRowId={(row) => row.year} empty={t("empty")} initialSorting={[{ id: "year", desc: true }]} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("monthlyTitle")}</h2>
        <DataTable
          columns={columns.monthly}
          data={rows}
          getRowId={(row) => `${row.month}-${row.source}`}
          empty={t("empty")}
          pageSize={24}
          initialSorting={[{ id: "month", desc: true }]}
          toolbar={(table) => (
            <div className="flex flex-col gap-2 sm:flex-row">
              <SelectFilter
                table={table}
                columnId="year"
                label={t("columns.year")}
                allLabel={t("allYears")}
                options={years.map(({ year }) => ({ value: year, label: year }))}
              />
              <SelectFilter table={table} columnId="source" label={t("columns.source")} allLabel={t("allSources")} options={sourceOptions} />
            </div>
          )}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("collectorsTitle")}</h2>
        <DataTable columns={columns.status} data={collectors} getRowId={(row) => row.name} empty={t("empty")} />
      </section>

      <CarbonInvoices invoices={invoices} />

      <CarbonActions actions={actions} />

      <CarbonMilestones milestones={milestones} />

      <section className="flex flex-col gap-3">
        <Card>
          <CardHeader>
            <CardTitle>{t("addTitle")}</CardTitle>
            <CardDescription>{common("requiredNote")}</CardDescription>
          </CardHeader>
          <CardContent>
            <FactorForm onDone={() => {}} />
          </CardContent>
        </Card>
        <DataTable
          columns={columns.factors}
          data={factors}
          getRowId={(row) => row.id}
          empty={t("emptyFactors")}
          initialSorting={[{ id: "metric", desc: false }]}
          toolbar={(table) => (
            <div className="flex flex-col gap-2 sm:flex-row">
              <SelectFilter
                table={table}
                columnId="source"
                label={t("columns.source")}
                allLabel={t("allSources")}
                options={[{ value: "any", label: t("anySource") }, ...sourceOptions]}
              />
              <SelectFilter
                table={table}
                columnId="metric"
                label={t("columns.metric")}
                allLabel={t("allMetrics")}
                options={FACTOR_METRICS.map((value) => ({ value, label: t(`metrics.${value}`) }))}
              />
            </div>
          )}
        />
      </section>

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("editTitle")}</DialogTitle>
            <DialogDescription>{common("requiredNote")}</DialogDescription>
          </DialogHeader>
          {editing ? <FactorForm key={editing.id} factor={editing} onDone={() => setEditing(null)} /> : null}
        </DialogContent>
      </Dialog>

      <DeleteDialog
        open={!!deleting}
        name={deleting ? t(`metrics.${deleting.metric}`) : ""}
        pending={deletePending}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
