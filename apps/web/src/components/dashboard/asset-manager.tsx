"use client";

import { Loader2, Plus, Save } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { removeAsset, saveAsset } from "@/actions/cdn";
import { assetName, foldersOf, IMAGE_MIMES, validateAsset, type Category, type SlotId } from "@/lib/cdn/catalog";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { FieldGroup } from "@osthelia/dashboard-ui/components/field";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { AssetSync } from "./asset-sync";
import { CdnThumbnail, type CdnFile } from "./cdn-thumbnail";
import { ConfirmDialog } from "./confirm-dialog";
import { DateTime } from "./date-time";
import { DeleteDialog } from "./delete-dialog";
import { FileField } from "./file-field";
import { SearchFilter, SelectFilter } from "./filters";
import { FormAlert } from "./form-alert";
import { FormField } from "./form-field";
import { LastUpdated } from "./last-updated";
import { RowActions } from "./row-actions";
import { useServerForm } from "./use-server-form";
import { useDeleteFailed } from "./sign-in-again";

export type AssetRow = { name: string; updatedAt: string; files: Record<string, CdnFile | undefined> };

type Values = { name: string } & Partial<Record<SlotId, File | null>>;

function AssetForm({ category, names, asset, onDone }: { category: Category; names: Set<string>; asset?: AssetRow; onDone: () => void }) {
  const t = useTranslations("dashboard.cdn");
  const common = useTranslations("dashboard.common");
  const id = `${category.id}-${asset?.name ?? "new"}`;
  const empty: Values = { name: asset?.name ?? "" };
  const [confirming, setConfirming] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const confirmed = useRef(false);

  const exists = (name: string) => !!asset || names.has(assetName(category, name));
  const form = useServerForm<Values>({
    initial: empty,
    validate: (values) => validateAsset(category, values.name, values, !exists(values.name), !!asset),
    submit: (values) => {
      const data = new FormData();
      data.set("category", category.id);
      data.set("name", values.name);
      data.set("replace", String(exists(values.name)));
      if (asset) data.set("target", asset.name);
      for (const slot of category.slots) {
        const file = values[slot.id];
        if (file) data.set(slot.id, file);
      }
      return saveAsset(data);
    },
    onSuccess: () => {
      toast.success(exists(values.name) ? common("saved") : common("added"));
      form.reset(empty);
      onDone();
    },
  });
  const { values, set, errors } = form;
  const replacing = exists(values.name);
  const name = assetName(category, values.name);

  // Replacing from the add form is easy to do by mistake, so it is confirmed first.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const valid = Object.keys(validateAsset(category, values.name, values, !replacing)).length === 0;
    if (!asset && replacing && valid && !confirmed.current) {
      event.preventDefault();
      setConfirming(true);
      return;
    }
    confirmed.current = false;
    form.handleSubmit(event);
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      <FormAlert failure={form.failure} hasFieldErrors={Object.keys(errors).length > 0} />
      <FieldGroup className="grid gap-5 sm:grid-cols-2">
        {asset ? null : (
          <FormField
            id={`${id}-name`}
            label={t("fields.name")}
            hint={t(category.nested ? "hints.nameNested" : "hints.name")}
            required
            error={errors.name}
            className="sm:col-span-2"
          >
            <Input id={`${id}-name`} value={values.name} onChange={(e) => set("name", e.target.value)} aria-invalid={!!errors.name} />
            {name ? <p className="text-xs text-muted-foreground">{replacing ? t("existing", { name }) : t("fileName", { name })}</p> : null}
          </FormField>
        )}
        {category.slots.map((slot) => (
          <FormField
            key={slot.id}
            id={`${id}-${slot.id}`}
            label={t(`slots.${slot.id}`)}
            hint={t(`slotHints.${slot.id}`)}
            required={!replacing}
            error={errors[slot.id]}
          >
            <FileField
              id={`${id}-${slot.id}`}
              value={values[slot.id] ?? null}
              onChange={(file) => set(slot.id, file)}
              accept={IMAGE_MIMES}
              invalid={!!errors[slot.id]}
            />
          </FormField>
        ))}
      </FieldGroup>
      <div className="flex justify-end">
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : replacing ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {form.pending ? common("saving") : replacing ? t("replace") : common("add")}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        title={t("confirmReplaceTitle")}
        body={t("confirmReplaceBody", { name })}
        confirmLabel={t("replace")}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          confirmed.current = true;
          formRef.current?.requestSubmit();
        }}
      />
    </form>
  );
}

export function AssetManager({ category, assets }: { category: Category; assets: AssetRow[] }) {
  const t = useTranslations("dashboard.cdn");
  const common = useTranslations("dashboard.common");
  const deleteFailed = useDeleteFailed();
  const [editing, setEditing] = useState<AssetRow | null>(null);
  const [deleting, setDeleting] = useState<AssetRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const folders = useMemo(() => foldersOf(category), [category]);
  const names = useMemo(() => new Set(assets.map((asset) => asset.name)), [assets]);
  const lastUpdate = assets.reduce<string | null>((latest, asset) => (!latest || asset.updatedAt > latest ? asset.updatedAt : latest), null);

  const columns = useMemo<ColumnDef<AssetRow>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => <SortHeader column={column}>{t("columns.name")}</SortHeader>,
        cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
      },
      {
        id: "files",
        header: () => t("columns.files"),
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex gap-2">
            {folders.map((folder) => (
              <CdnThumbnail
                key={folder}
                name={row.original.name}
                file={row.original.files[folder]}
                label={t(row.original.files[folder] ? "openFile" : "missingFile", { name: folder ? t(`folders.${folder}`) : row.original.name })}
              />
            ))}
          </div>
        ),
      },
      ...(folders.length > 1
        ? [
            {
              id: "status",
              accessorFn: (row: AssetRow) => (folders.every((folder) => row.files[folder]) ? "complete" : "incomplete"),
              header: ({ column }) => <SortHeader column={column}>{t("columns.status")}</SortHeader>,
              filterFn: "equalsString",
              cell: ({ getValue }) => {
                const status = getValue() as "complete" | "incomplete";
                return <Badge variant={status === "complete" ? "success" : "warning"}>{t(`status.${status}`)}</Badge>;
              },
            } satisfies ColumnDef<AssetRow>,
          ]
        : []),
      {
        accessorKey: "updatedAt",
        header: ({ column }) => <SortHeader column={column}>{t("columns.updatedAt")}</SortHeader>,
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            <DateTime date={row.original.updatedAt} />
          </span>
        ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{common("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => <RowActions name={row.original.name} onEdit={() => setEditing(row.original)} onDelete={() => setDeleting(row.original)} />,
      },
    ],
    [t, common, folders],
  );

  async function confirmDelete() {
    if (!deleting) return;
    setDeletePending(true);
    const result = await removeAsset(category.id, deleting.name).catch(() => null);
    setDeletePending(false);
    if (result?.ok) toast.success(common("deleted"));
    else deleteFailed(result);
    setDeleting(null);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <LastUpdated date={lastUpdate} />
      </div>

      {category.synced ? <AssetSync category={category.id} /> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("addTitle")}</CardTitle>
          <CardDescription>{common("requiredNote")}</CardDescription>
        </CardHeader>
        <CardContent>
          <AssetForm category={category} names={names} onDone={() => {}} />
        </CardContent>
      </Card>

      <DataTable
        columns={columns}
        data={assets}
        getRowId={(row) => row.name}
        empty={t("empty")}
        initialSorting={[{ id: "name", desc: false }]}
        toolbar={(table) => (
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchFilter table={table} placeholder={t("searchPlaceholder")} />
            {folders.length > 1 ? (
              <SelectFilter
                table={table}
                columnId="status"
                label={t("columns.status")}
                allLabel={t("status.all")}
                options={(["complete", "incomplete"] as const).map((value) => ({ value, label: t(`status.${value}`) }))}
              />
            ) : null}
          </div>
        )}
      />

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("editTitle", { name: editing?.name ?? "" })}</DialogTitle>
            <DialogDescription>{t("editLead")}</DialogDescription>
          </DialogHeader>
          {editing ? <AssetForm key={editing.name} category={category} names={names} asset={editing} onDone={() => setEditing(null)} /> : null}
        </DialogContent>
      </Dialog>

      <DeleteDialog open={!!deleting} name={deleting?.name ?? ""} pending={deletePending} onConfirm={confirmDelete} onCancel={() => setDeleting(null)} />
    </div>
  );
}
