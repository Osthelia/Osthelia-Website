"use client";

import { ArrowUpRight, Loader2, Plus, Save } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { removeCarbonAction, saveCarbonAction } from "@/actions/dashboard";
import type { CarbonActionRow } from "@osthelia/db";
import { CARBON_ACTION_KINDS, CARBON_SOURCES } from "@osthelia/db/options";
import { carbonTitle } from "@/lib/carbon/title";
import { EMPTY_CARBON_ACTION, validateCarbonAction, type CarbonActionInput } from "@/lib/dashboard/validation";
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
import { TitleTranslations } from "./title-translations";
import { useServerForm } from "./use-server-form";
import { useDeleteFailed } from "./sign-in-again";

const check = (values: CarbonActionInput) => {
  const result = validateCarbonAction(values);
  return result.ok ? {} : result.errors;
};

function toInput(row: CarbonActionRow): CarbonActionInput {
  return { ...row, translations: row.titleTranslations, percent: row.percent === null ? "" : String(row.percent), validTo: row.validTo ?? "" };
}

type TextKey = "percent" | "validFrom" | "validTo" | "titleFr" | "titleEn" | "url";

function ActionForm({ action, onDone }: { action?: CarbonActionRow; onDone: () => void }) {
  const t = useTranslations("dashboard.carbon");
  const common = useTranslations("dashboard.common");
  const id = `action-${action?.id ?? "new"}`;
  const form = useServerForm<CarbonActionInput>({
    initial: action ? toInput(action) : EMPTY_CARBON_ACTION,
    validate: check,
    submit: (values) => saveCarbonAction(action?.id ?? null, values),
    onSuccess: () => {
      toast.success(action ? common("saved") : common("added"));
      form.reset(action ? undefined : EMPTY_CARBON_ACTION);
      onDone();
    },
  });
  const { values, set, errors } = form;
  const field = (key: TextKey, label: string, required: boolean, type = "text", hint?: string) => (
    <FormField id={`${id}-${key}`} label={label} required={required} error={errors[key]} hint={hint}>
      <Input id={`${id}-${key}`} type={type} value={values[key]} onChange={(e) => set(key, e.target.value)} aria-invalid={!!errors[key]} />
    </FormField>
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
        <FormField id={`${id}-kind`} label={t("fields.kind")} required error={errors.kind} hint={t("hints.kind")}>
          <EnumSelect
            id={`${id}-kind`}
            value={values.kind}
            onChange={(value) => set("kind", value)}
            options={CARBON_ACTION_KINDS.map((value) => ({ value, label: t(`kinds.${value}`) }))}
            invalid={!!errors.kind}
          />
        </FormField>
        {values.kind === "offset" ? field("percent", t("fields.percent"), true, "text", t("hints.percent")) : null}
        {field("validFrom", t("fields.validFrom"), true, "date")}
        {field("validTo", t("fields.validTo"), false, "date", t("hints.validTo"))}
        {field("titleFr", t("fields.titleFr"), true)}
        {field("titleEn", t("fields.titleEn"), true)}
        {field("url", t("fields.url"), true, "url")}
      </FieldGroup>
      <TitleTranslations id={id} values={values.translations} errors={errors} onChange={(value) => set("translations", value)} />
      <div className="flex justify-end">
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : action ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {form.pending ? common("saving") : action ? common("save") : common("add")}
        </Button>
      </div>
    </form>
  );
}

export function CarbonActions({ actions }: { actions: CarbonActionRow[] }) {
  const t = useTranslations("dashboard.carbon");
  const common = useTranslations("dashboard.common");
  const deleteFailed = useDeleteFailed();
  const locale = useLocale();
  const [editing, setEditing] = useState<CarbonActionRow | null>(null);
  const [deleting, setDeleting] = useState<CarbonActionRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const titleOf = (row: CarbonActionRow) => carbonTitle(row, locale);

  const columns = useMemo<ColumnDef<CarbonActionRow>[]>(() => {
    const sortable = (key: string): ColumnDef<CarbonActionRow>["header"] =>
      function Header({ column }) {
        return <SortHeader column={column}>{t(`columns.${key}`)}</SortHeader>;
      };
    return [
      { accessorKey: "source", header: sortable("source"), cell: ({ row }) => t(`sources.${row.original.source}`), filterFn: "equalsString" },
      { accessorKey: "kind", header: sortable("kind"), cell: ({ row }) => t(`kinds.${row.original.kind}`), filterFn: "equalsString" },
      {
        id: "title",
        accessorFn: (row) => carbonTitle(row, locale),
        header: sortable("label"),
        cell: ({ row, getValue }) => (
          <a
            href={row.original.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-w-48 items-center gap-1 whitespace-normal underline-offset-4 hover:underline active:opacity-70"
          >
            {getValue<string>()}
            <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
          </a>
        ),
      },
      { accessorKey: "percent", header: sortable("percent"), cell: ({ row }) => (row.original.percent === null ? "-" : `${row.original.percent} %`) },
      { accessorKey: "validFrom", header: sortable("validFrom") },
      {
        id: "actions",
        header: () => <span className="sr-only">{common("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <RowActions name={t(`sources.${row.original.source}`)} onEdit={() => setEditing(row.original)} onDelete={() => setDeleting(row.original)} />
        ),
      },
    ];
  }, [t, common, locale]);

  async function confirmDelete() {
    if (!deleting) return;
    setDeletePending(true);
    const result = await removeCarbonAction(deleting.id).catch(() => null);
    setDeletePending(false);
    if (result?.ok) toast.success(common("deleted"));
    else deleteFailed(result);
    setDeleting(null);
  }

  return (
    <section className="flex flex-col gap-3">
      <Card>
        <CardHeader>
          <CardTitle>{t("addActionTitle")}</CardTitle>
          <CardDescription>{common("requiredNote")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm onDone={() => {}} />
        </CardContent>
      </Card>
      <DataTable
        columns={columns}
        data={actions}
        getRowId={(row) => row.id}
        empty={t("emptyActions")}
        initialSorting={[{ id: "source", desc: false }]}
        toolbar={(table) => (
          <div className="flex flex-col gap-2 sm:flex-row">
            <SelectFilter
              table={table}
              columnId="source"
              label={t("columns.source")}
              allLabel={t("allSources")}
              options={CARBON_SOURCES.map((value) => ({ value, label: t(`sources.${value}`) }))}
            />
            <SelectFilter
              table={table}
              columnId="kind"
              label={t("columns.kind")}
              allLabel={t("allKinds")}
              options={CARBON_ACTION_KINDS.map((value) => ({ value, label: t(`kinds.${value}`) }))}
            />
          </div>
        )}
      />

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("editActionTitle")}</DialogTitle>
            <DialogDescription>{common("requiredNote")}</DialogDescription>
          </DialogHeader>
          {editing ? <ActionForm key={editing.id} action={editing} onDone={() => setEditing(null)} /> : null}
        </DialogContent>
      </Dialog>

      <DeleteDialog
        open={!!deleting}
        name={deleting ? titleOf(deleting) : ""}
        pending={deletePending}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </section>
  );
}
