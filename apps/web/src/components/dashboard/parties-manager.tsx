"use client";

import { Eye, EyeOff, Loader2, Plus, Save } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { removeParty, saveParty } from "@/actions/dashboard";
import type { PartyRow } from "@osthelia/db";
import { DONOR_TYPES, PARTY_KINDS } from "@osthelia/db/options";
import { getPartyPublicName } from "@/lib/finance";
import { EMPTY_PARTY, validateParty, type PartyInput } from "@/lib/dashboard/validation";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { FieldGroup } from "@osthelia/dashboard-ui/components/field";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { Switch } from "@osthelia/dashboard-ui/components/switch";
import { Textarea } from "@osthelia/dashboard-ui/components/textarea";
import { DeleteDialog } from "./delete-dialog";
import { EnumSelect } from "./enum-select";
import { SearchFilter, SelectFilter } from "./filters";
import { FormAlert } from "./form-alert";
import { FormField } from "./form-field";
import { Logo } from "./logo";
import { RowActions } from "./row-actions";
import { useServerForm } from "./use-server-form";
import { useDeleteFailed } from "./sign-in-again";

const check = (values: PartyInput) => {
  const result = validateParty(values);
  return result.ok ? {} : result.errors;
};

function toInput(party: PartyRow): PartyInput {
  return {
    kind: party.kind,
    name: party.name,
    firstName: party.firstName ?? "",
    lastName: party.lastName ?? "",
    nickname: party.nickname ?? "",
    donorType: party.donorType ?? "",
    website: party.website ?? "",
    email: party.email ?? "",
    address: party.address ?? "",
    taxId: party.taxId ?? "",
    showNamePublicly: party.showNamePublicly,
  };
}

function PartyForm({ party, onDone }: { party?: PartyRow; onDone: () => void }) {
  const t = useTranslations("dashboard.parties");
  const common = useTranslations("dashboard.common");
  const id = party?.id ?? "new";
  const form = useServerForm<PartyInput>({
    initial: party ? toInput(party) : EMPTY_PARTY,
    validate: check,
    submit: (values) => saveParty(party?.id ?? null, values),
    onSuccess: () => {
      toast.success(party ? common("saved") : common("added"));
      form.reset(party ? undefined : EMPTY_PARTY);
      onDone();
    },
  });
  const { values, set, errors } = form;
  const isDonor = values.kind === "donor";
  const isIndividual = isDonor && values.donorType === "individual";

  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-5">
      <FormAlert failure={form.failure} hasFieldErrors={Object.keys(errors).length > 0} />
      <FieldGroup className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <FormField id={`${id}-kind`} label={t("fields.kind")} required error={errors.kind}>
          <EnumSelect
            id={`${id}-kind`}
            value={values.kind}
            onChange={(value) => set("kind", value)}
            options={PARTY_KINDS.map((value) => ({ value, label: t(`kinds.${value}`) }))}
            invalid={!!errors.kind}
          />
        </FormField>
        {isDonor ? (
          <FormField id={`${id}-donorType`} label={t("fields.donorType")} required error={errors.donorType}>
            <EnumSelect
              id={`${id}-donorType`}
              value={values.donorType}
              onChange={(value) => set("donorType", value)}
              options={DONOR_TYPES.map((value) => ({ value, label: t(`donorTypes.${value}`) }))}
              invalid={!!errors.donorType}
            />
          </FormField>
        ) : null}
        {isIndividual ? (
          <>
            <FormField id={`${id}-firstName`} label={t("fields.firstName")} required error={errors.firstName}>
              <Input id={`${id}-firstName`} value={values.firstName} onChange={(e) => set("firstName", e.target.value)} aria-invalid={!!errors.firstName} />
            </FormField>
            <FormField id={`${id}-lastName`} label={t("fields.lastName")} required error={errors.lastName}>
              <Input id={`${id}-lastName`} value={values.lastName} onChange={(e) => set("lastName", e.target.value)} aria-invalid={!!errors.lastName} />
            </FormField>
            <FormField id={`${id}-nickname`} label={t("fields.nickname")} error={errors.nickname} hint={t("hints.nickname")}>
              <Input id={`${id}-nickname`} value={values.nickname} onChange={(e) => set("nickname", e.target.value)} aria-invalid={!!errors.nickname} />
            </FormField>
          </>
        ) : (
          <FormField id={`${id}-name`} label={t("fields.name")} required error={errors.name}>
            <Input id={`${id}-name`} value={values.name} onChange={(e) => set("name", e.target.value)} aria-invalid={!!errors.name} />
          </FormField>
        )}
        <FormField id={`${id}-website`} label={t("fields.website")} error={errors.website}>
          <Input
            id={`${id}-website`}
            value={values.website}
            onChange={(e) => set("website", e.target.value)}
            placeholder="https://"
            aria-invalid={!!errors.website}
          />
        </FormField>
        <FormField id={`${id}-email`} label={t("fields.email")} error={errors.email}>
          <Input id={`${id}-email`} type="email" value={values.email} onChange={(e) => set("email", e.target.value)} aria-invalid={!!errors.email} />
        </FormField>
        <FormField id={`${id}-taxId`} label={t("fields.taxId")} error={errors.taxId} hint={t("hints.taxId")}>
          <Input id={`${id}-taxId`} value={values.taxId} onChange={(e) => set("taxId", e.target.value)} aria-invalid={!!errors.taxId} />
        </FormField>
        <FormField id={`${id}-address`} label={t("fields.address")} error={errors.address} hint={t("hints.address")} className="sm:col-span-2 lg:col-span-3">
          <Textarea id={`${id}-address`} rows={2} value={values.address} onChange={(e) => set("address", e.target.value)} aria-invalid={!!errors.address} />
        </FormField>
        {isDonor ? (
          <div className="flex items-start gap-3 sm:col-span-2 lg:col-span-3">
            <Switch id={`${id}-showNamePublicly`} checked={values.showNamePublicly} onCheckedChange={(checked) => set("showNamePublicly", checked)} />
            <div className="flex flex-col gap-0.5">
              <label htmlFor={`${id}-showNamePublicly`} className="cursor-pointer text-sm font-medium">
                {t("fields.showNamePublicly")}
              </label>
              <p className="text-xs text-muted-foreground">{t("hints.showNamePublicly")}</p>
            </div>
          </div>
        ) : null}
      </FieldGroup>
      <div className="flex justify-end">
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : party ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {form.pending ? common("saving") : party ? common("save") : common("add")}
        </Button>
      </div>
    </form>
  );
}

export function PartiesManager({ parties }: { parties: PartyRow[] }) {
  const t = useTranslations("dashboard.parties");
  const common = useTranslations("dashboard.common");
  const deleteFailed = useDeleteFailed();
  const [editing, setEditing] = useState<PartyRow | null>(null);
  const [deleting, setDeleting] = useState<PartyRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const columns = useMemo<ColumnDef<PartyRow>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => <SortHeader column={column}>{t("columns.name")}</SortHeader>,
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <Logo name={row.original.name} src={null} square />
            <span className="font-medium">{row.original.name}</span>
          </div>
        ),
      },
      {
        accessorKey: "kind",
        header: ({ column }) => <SortHeader column={column}>{t("columns.kind")}</SortHeader>,
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1.5">
            <Badge variant={row.original.kind === "donor" ? "success" : "secondary"}>{t(`kinds.${row.original.kind}`)}</Badge>
            {row.original.donorType ? <Badge variant="outline">{t(`donorTypes.${row.original.donorType}`)}</Badge> : null}
          </div>
        ),
        filterFn: "equalsString",
        enableGlobalFilter: false,
      },
      {
        accessorKey: "showNamePublicly",
        header: ({ column }) => <SortHeader column={column}>{t("columns.publicName")}</SortHeader>,
        cell: ({ row }) => {
          if (row.original.kind === "provider") return <span className="text-muted-foreground">{t("alwaysPublic")}</span>;
          return row.original.showNamePublicly ? (
            <Badge variant="info">
              <Eye aria-hidden="true" />
              {getPartyPublicName(row.original)}
            </Badge>
          ) : (
            <Badge variant="secondary">
              <EyeOff aria-hidden="true" />
              {t("anonymous")}
            </Badge>
          );
        },
        enableGlobalFilter: false,
      },
      {
        accessorKey: "email",
        header: ({ column }) => <SortHeader column={column}>{t("columns.contact")}</SortHeader>,
        cell: ({ row }) => (
          <div className="flex flex-col text-sm">
            {row.original.email ? <span>{row.original.email}</span> : null}
            {row.original.website ? (
              <a href={row.original.website} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-4 hover:underline">
                {row.original.website}
              </a>
            ) : null}
            {!row.original.email && !row.original.website ? "-" : null}
          </div>
        ),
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
    const result = await removeParty(deleting.id).catch(() => null);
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
          <PartyForm onDone={() => {}} />
        </CardContent>
      </Card>

      <DataTable
        columns={columns}
        data={parties}
        getRowId={(row) => row.id}
        empty={t("empty")}
        initialSorting={[{ id: "name", desc: false }]}
        toolbar={(table) => (
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchFilter table={table} placeholder={t("searchPlaceholder")} />
            <SelectFilter
              table={table}
              columnId="kind"
              label={t("columns.kind")}
              allLabel={t("allKinds")}
              options={PARTY_KINDS.map((value) => ({ value, label: t(`kinds.${value}`) }))}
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
          {editing ? <PartyForm key={editing.id} party={editing} onDone={() => setEditing(null)} /> : null}
        </DialogContent>
      </Dialog>

      <DeleteDialog open={!!deleting} name={deleting?.name ?? ""} pending={deletePending} onConfirm={confirmDelete} onCancel={() => setDeleting(null)} />
    </div>
  );
}
