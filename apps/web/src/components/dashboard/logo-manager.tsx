"use client";

import { Loader2, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { saveLogo } from "@/actions/cdn";
import { LOGO_MIMES, LOGO_OWNERS, LOGO_SIZES, LOGO_VARIANTS, validateLogo, type LogoInput, type LogoVariant } from "@/lib/cdn/catalog";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { FieldGroup } from "@osthelia/dashboard-ui/components/field";
import { Segmented } from "@osthelia/dashboard-ui/components/segmented";
import { CdnThumbnail, type CdnFile } from "./cdn-thumbnail";
import { ConfirmDialog } from "./confirm-dialog";
import { DateTime } from "./date-time";
import { FileField } from "./file-field";
import { SearchFilter } from "./filters";
import { FormAlert } from "./form-alert";
import { FormField } from "./form-field";
import { LastUpdated } from "./last-updated";
import { SelectField } from "./select-field";
import { useServerForm } from "./use-server-form";

export type LogoRow = { owner: string; name: string; variant: LogoVariant; updatedAt: string | null; files: Record<number, CdnFile | undefined> };

const EMPTY: LogoInput = { owner: "", variant: "black", file: null };

function LogoForm({ logos }: { logos: LogoRow[] }) {
  const t = useTranslations("dashboard.cdn.logos");
  const common = useTranslations("dashboard.common");
  const [confirming, setConfirming] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const confirmed = useRef(false);

  const form = useServerForm<LogoInput>({
    initial: EMPTY,
    validate: validateLogo,
    submit: (values) => {
      const data = new FormData();
      data.set("owner", values.owner);
      data.set("variant", values.variant);
      if (values.file) data.set("file", values.file);
      return saveLogo(data);
    },
    onSuccess: () => {
      toast.success(common("saved"));
      form.reset(EMPTY);
    },
  });
  const { values, set, errors } = form;
  const current = logos.find((logo) => logo.owner === values.owner && logo.variant === values.variant);

  // A logo already online is used elsewhere, replacing it is confirmed first.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (current?.updatedAt && Object.keys(validateLogo(values)).length === 0 && !confirmed.current) {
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
      <FieldGroup className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <FormField id="logo-owner" label={t("fields.owner")} required error={errors.owner}>
          <SelectField
            id="logo-owner"
            options={LOGO_OWNERS.map((owner) => ({ value: owner.id, label: owner.name }))}
            value={values.owner}
            onValueChange={(value) => set("owner", value)}
            invalid={!!errors.owner}
          />
        </FormField>
        <FormField id="logo-variant" label={t("fields.variant")} hint={t("hints.variant")} required error={errors.variant}>
          <Segmented
            label={t("fields.variant")}
            value={values.variant as LogoVariant}
            options={LOGO_VARIANTS.map((variant) => ({ value: variant, label: t(`variants.${variant}`) }))}
            onValueChange={(value) => set("variant", value)}
          />
        </FormField>
        <FormField id="logo-file" label={t("fields.file")} hint={t("hints.file")} required error={errors.file}>
          <FileField id="logo-file" value={values.file} onChange={(file) => set("file", file)} accept={LOGO_MIMES} invalid={!!errors.file} />
        </FormField>
      </FieldGroup>
      <div className="flex justify-end">
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
          {form.pending ? t("converting") : t("upload")}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        title={t("confirmTitle")}
        body={t("confirmBody", { name: current?.name ?? "", variant: t(`variants.${values.variant as LogoVariant}`) })}
        confirmLabel={t("upload")}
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

export function LogoManager({ logos }: { logos: LogoRow[] }) {
  const t = useTranslations("dashboard.cdn.logos");
  const cdn = useTranslations("dashboard.cdn");
  const lastUpdate = logos.reduce<string | null>((latest, logo) => (logo.updatedAt && (!latest || logo.updatedAt > latest) ? logo.updatedAt : latest), null);

  const columns = useMemo<ColumnDef<LogoRow>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => <SortHeader column={column}>{t("columns.owner")}</SortHeader>,
        cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
      },
      {
        id: "variant",
        accessorFn: (row) => t(`variants.${row.variant}`),
        header: ({ column }) => <SortHeader column={column}>{t("columns.variant")}</SortHeader>,
      },
      {
        id: "files",
        header: () => t("columns.sizes"),
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex gap-3">
            {LOGO_SIZES.map((size) => (
              <div key={size} className="flex flex-col items-center gap-1">
                <CdnThumbnail
                  name={row.original.name}
                  file={row.original.files[size]}
                  label={cdn(row.original.files[size] ? "openFile" : "missingFile", { name: `${size} px` })}
                  dark={row.original.variant === "white"}
                />
                <span className="text-xs text-muted-foreground tabular-nums">{size}</span>
              </div>
            ))}
          </div>
        ),
      },
      {
        id: "updatedAt",
        accessorFn: (row) => row.updatedAt ?? "",
        header: ({ column }) => <SortHeader column={column}>{cdn("columns.updatedAt")}</SortHeader>,
        cell: ({ row }) => <span className="text-muted-foreground">{row.original.updatedAt ? <DateTime date={row.original.updatedAt} /> : "-"}</span>,
      },
    ],
    [t, cdn],
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <LastUpdated date={lastUpdate} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{t("addTitle")}</CardTitle>
          <CardDescription>{t("lead")}</CardDescription>
        </CardHeader>
        <CardContent>
          <LogoForm logos={logos} />
        </CardContent>
      </Card>
      <DataTable
        columns={columns}
        data={logos}
        getRowId={(row) => `${row.owner}-${row.variant}`}
        empty={cdn("empty")}
        toolbar={(table) => <SearchFilter table={table} placeholder={t("searchPlaceholder")} />}
      />
    </div>
  );
}
