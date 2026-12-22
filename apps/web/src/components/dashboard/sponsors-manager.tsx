"use client";

import { Loader2, Plus, Save, Trash2, Undo2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { removeSponsor, saveSponsor } from "@/actions/dashboard";
import type { SponsorRow } from "@osthelia/db";
import { LOGO_MIMES } from "@/lib/cdn/catalog";
import { validateSponsor, type SponsorInput } from "@/lib/dashboard/validation";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { FieldGroup } from "@osthelia/dashboard-ui/components/field";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { Textarea } from "@osthelia/dashboard-ui/components/textarea";
import { DeleteDialog } from "./delete-dialog";
import { FileField } from "./file-field";
import { SearchFilter } from "./filters";
import { FormAlert } from "./form-alert";
import { FormField } from "./form-field";
import { Logo } from "./logo";
import { RowActions } from "./row-actions";
import { useServerForm } from "./use-server-form";
import { useDeleteFailed } from "./sign-in-again";

const EMPTY: SponsorInput = { name: "", href: "", logo: null, removeLogo: false, description: "" };

const check = (values: SponsorInput) => {
  const result = validateSponsor(values);
  return result.ok ? {} : result.errors;
};

function SponsorForm({ sponsor, onDone }: { sponsor?: SponsorRow; onDone: () => void }) {
  const t = useTranslations("dashboard.sponsors");
  const common = useTranslations("dashboard.common");
  const id = sponsor?.slug ?? "new";
  const form = useServerForm<SponsorInput>({
    initial: sponsor ? { ...EMPTY, name: sponsor.name, href: sponsor.href, description: sponsor.description } : EMPTY,
    validate: check,
    submit: (values) => {
      const data = new FormData();
      if (sponsor) data.set("slug", sponsor.slug);
      data.set("name", values.name);
      data.set("href", values.href);
      data.set("description", values.description);
      data.set("removeLogo", String(values.removeLogo));
      if (values.logo) data.set("logo", values.logo);
      return saveSponsor(data);
    },
    onSuccess: () => {
      toast.success(sponsor ? common("saved") : common("added"));
      form.reset(sponsor ? undefined : EMPTY);
      onDone();
    },
  });
  const { values, set, errors } = form;

  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-5">
      <FormAlert failure={form.failure} hasFieldErrors={Object.keys(errors).length > 0} />
      <FieldGroup className="grid gap-5 sm:grid-cols-2">
        <FormField id={`${id}-name`} label={t("fields.name")} required error={errors.name}>
          <Input id={`${id}-name`} value={values.name} onChange={(e) => set("name", e.target.value)} aria-invalid={!!errors.name} />
        </FormField>
        <FormField id={`${id}-href`} label={t("fields.href")} required error={errors.href}>
          <Input id={`${id}-href`} value={values.href} onChange={(e) => set("href", e.target.value)} placeholder="https://" aria-invalid={!!errors.href} />
        </FormField>
        <FormField id={`${id}-logo`} label={t("fields.logo")} error={errors.logo} hint={t("hints.logo")}>
          <div className="flex flex-col gap-3">
            <FileField id={`${id}-logo`} value={values.logo} onChange={(file) => set("logo", file)} accept={LOGO_MIMES} invalid={!!errors.logo} />
            {sponsor?.logo && !values.logo ? (
              <div className="flex items-center gap-3">
                {values.removeLogo ? null : (
                  <Logo name={sponsor.name} src={sponsor.logo} square className="size-10 border border-border [&>img]:object-contain" />
                )}
                <Button type="button" variant="ghost" size="sm" onClick={() => set("removeLogo", !values.removeLogo)}>
                  {values.removeLogo ? <Undo2 aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
                  {values.removeLogo ? t("keepLogo") : t("removeLogo")}
                </Button>
              </div>
            ) : null}
          </div>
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
            rows={3}
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
            aria-invalid={!!errors.description}
          />
        </FormField>
      </FieldGroup>
      <div className="flex justify-end">
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : sponsor ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {form.pending ? common("saving") : sponsor ? common("save") : common("add")}
        </Button>
      </div>
    </form>
  );
}

export function SponsorsManager({ sponsors }: { sponsors: SponsorRow[] }) {
  const t = useTranslations("dashboard.sponsors");
  const common = useTranslations("dashboard.common");
  const deleteFailed = useDeleteFailed();
  const [editing, setEditing] = useState<SponsorRow | null>(null);
  const [deleting, setDeleting] = useState<SponsorRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const columns = useMemo<ColumnDef<SponsorRow>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => <SortHeader column={column}>{t("columns.name")}</SortHeader>,
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <Logo name={row.original.name} src={row.original.logo} square className="[&>img]:object-contain" />
            <span className="font-medium">{row.original.name}</span>
          </div>
        ),
      },
      {
        accessorKey: "href",
        header: ({ column }) => <SortHeader column={column}>{t("columns.href")}</SortHeader>,
        cell: ({ row }) => (
          <a href={row.original.href} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-4 hover:underline">
            {row.original.href}
          </a>
        ),
      },
      {
        accessorKey: "description",
        header: ({ column }) => <SortHeader column={column}>{t("columns.description")}</SortHeader>,
        cell: ({ row }) => <span className="line-clamp-2 max-w-md text-muted-foreground">{row.original.description}</span>,
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{common("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => <RowActions name={row.original.name} onEdit={() => setEditing(row.original)} onDelete={() => setDeleting(row.original)} />,
      },
    ],
    [t, common],
  );

  async function confirmDelete() {
    if (!deleting) return;
    setDeletePending(true);
    const result = await removeSponsor(deleting.slug).catch(() => null);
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
          <SponsorForm onDone={() => {}} />
        </CardContent>
      </Card>

      <DataTable
        columns={columns}
        data={sponsors}
        getRowId={(row) => row.slug}
        empty={t("empty")}
        initialSorting={[{ id: "name", desc: false }]}
        toolbar={(table) => (
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchFilter table={table} placeholder={t("searchPlaceholder")} />
          </div>
        )}
      />

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("editTitle")}</DialogTitle>
            <DialogDescription>{common("requiredNote")}</DialogDescription>
          </DialogHeader>
          {editing ? <SponsorForm key={editing.slug} sponsor={editing} onDone={() => setEditing(null)} /> : null}
        </DialogContent>
      </Dialog>

      <DeleteDialog open={!!deleting} name={deleting?.name ?? ""} pending={deletePending} onConfirm={confirmDelete} onCancel={() => setDeleting(null)} />
    </div>
  );
}
