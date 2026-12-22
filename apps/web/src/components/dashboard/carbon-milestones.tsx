"use client";

import { Loader2, Plus, Save } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { removeCarbonMilestone, saveCarbonMilestone } from "@/actions/dashboard";
import type { CarbonMilestoneRow } from "@osthelia/db";
import { carbonTitle } from "@/lib/carbon/title";
import { EMPTY_CARBON_MILESTONE, validateCarbonMilestone, type CarbonMilestoneInput } from "@/lib/dashboard/validation";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { FieldGroup } from "@osthelia/dashboard-ui/components/field";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { DeleteDialog } from "./delete-dialog";
import { SelectFilter } from "./filters";
import { FormAlert } from "./form-alert";
import { FormField } from "./form-field";
import { RowActions } from "./row-actions";
import { TitleTranslations } from "./title-translations";
import { useServerForm } from "./use-server-form";
import { useDeleteFailed } from "./sign-in-again";

const check = (values: CarbonMilestoneInput) => {
  const result = validateCarbonMilestone(values);
  return result.ok ? {} : result.errors;
};

function MilestoneForm({ milestone, onDone }: { milestone?: CarbonMilestoneRow; onDone: () => void }) {
  const t = useTranslations("dashboard.carbon");
  const common = useTranslations("dashboard.common");
  const id = `milestone-${milestone?.id ?? "new"}`;
  const form = useServerForm<CarbonMilestoneInput>({
    initial: milestone
      ? { day: milestone.day, titleFr: milestone.titleFr, titleEn: milestone.titleEn, translations: milestone.titleTranslations }
      : EMPTY_CARBON_MILESTONE,
    validate: check,
    submit: (values) => saveCarbonMilestone(milestone?.id ?? null, values),
    onSuccess: () => {
      toast.success(milestone ? common("saved") : common("added"));
      form.reset(milestone ? undefined : EMPTY_CARBON_MILESTONE);
      onDone();
    },
  });
  const { values, set, errors } = form;
  const field = (key: "day" | "titleFr" | "titleEn", label: string, type = "text") => (
    <FormField id={`${id}-${key}`} label={label} required error={errors[key]}>
      <Input id={`${id}-${key}`} type={type} value={values[key]} onChange={(e) => set(key, e.target.value)} aria-invalid={!!errors[key]} />
    </FormField>
  );

  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-5">
      <FormAlert failure={form.failure} hasFieldErrors={Object.keys(errors).length > 0} />
      <FieldGroup className="grid gap-5 sm:grid-cols-3">
        {field("day", t("fields.day"), "date")}
        {field("titleFr", t("fields.titleFr"))}
        {field("titleEn", t("fields.titleEn"))}
      </FieldGroup>
      <TitleTranslations id={id} values={values.translations} errors={errors} onChange={(value) => set("translations", value)} />
      <div className="flex justify-end">
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : milestone ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {form.pending ? common("saving") : milestone ? common("save") : common("add")}
        </Button>
      </div>
    </form>
  );
}

export function CarbonMilestones({ milestones }: { milestones: CarbonMilestoneRow[] }) {
  const t = useTranslations("dashboard.carbon");
  const common = useTranslations("dashboard.common");
  const deleteFailed = useDeleteFailed();
  const locale = useLocale();
  const [editing, setEditing] = useState<CarbonMilestoneRow | null>(null);
  const [deleting, setDeleting] = useState<CarbonMilestoneRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const titleOf = (row: CarbonMilestoneRow) => carbonTitle(row, locale);
  const years = [...new Set(milestones.map((row) => row.day.slice(0, 4)))].sort().reverse();

  const columns = useMemo<ColumnDef<CarbonMilestoneRow>[]>(() => {
    const sortable = (key: string): ColumnDef<CarbonMilestoneRow>["header"] =>
      function Header({ column }) {
        return <SortHeader column={column}>{t(`columns.${key}`)}</SortHeader>;
      };
    return [
      { accessorKey: "day", header: sortable("day") },
      { id: "year", accessorFn: (row) => row.day.slice(0, 4), header: sortable("year"), filterFn: "equalsString" },
      { id: "title", accessorFn: (row) => carbonTitle(row, locale), header: sortable("label") },
      {
        id: "actions",
        header: () => <span className="sr-only">{common("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <RowActions name={carbonTitle(row.original, locale)} onEdit={() => setEditing(row.original)} onDelete={() => setDeleting(row.original)} />
        ),
      },
    ];
  }, [t, common, locale]);

  async function confirmDelete() {
    if (!deleting) return;
    setDeletePending(true);
    const result = await removeCarbonMilestone(deleting.id).catch(() => null);
    setDeletePending(false);
    if (result?.ok) toast.success(common("deleted"));
    else deleteFailed(result);
    setDeleting(null);
  }

  return (
    <section className="flex flex-col gap-3">
      <Card>
        <CardHeader>
          <CardTitle>{t("addMilestoneTitle")}</CardTitle>
          <CardDescription>{common("requiredNote")}</CardDescription>
        </CardHeader>
        <CardContent>
          <MilestoneForm onDone={() => {}} />
        </CardContent>
      </Card>
      <DataTable
        columns={columns}
        data={milestones}
        getRowId={(row) => row.id}
        empty={t("emptyMilestones")}
        initialSorting={[{ id: "day", desc: true }]}
        toolbar={(table) => (
          <SelectFilter
            table={table}
            columnId="year"
            label={t("columns.year")}
            allLabel={t("allYears")}
            options={years.map((year) => ({ value: year, label: year }))}
          />
        )}
      />

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("editMilestoneTitle")}</DialogTitle>
            <DialogDescription>{common("requiredNote")}</DialogDescription>
          </DialogHeader>
          {editing ? <MilestoneForm key={editing.id} milestone={editing} onDone={() => setEditing(null)} /> : null}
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
