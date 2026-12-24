"use client";

import { KeyRound, Loader2, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { deleteClient, rotateClientSecret, saveClient, type IdentityResult } from "@/actions/identity";
import { CLIENT_AUTH_METHODS, validateClient, type ClientInput } from "@/lib/identity/validation";
import type { AdminOAuthClient, Group } from "@osthelia/id-contract";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Checkbox } from "@osthelia/dashboard-ui/components/checkbox";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { Switch } from "@osthelia/dashboard-ui/components/switch";
import { Textarea } from "@osthelia/dashboard-ui/components/textarea";
import { ConfirmDialog } from "../confirm-dialog";
import { DateTime } from "../date-time";
import { DeleteDialog } from "../delete-dialog";
import { EnumSelect } from "../enum-select";
import { FormField } from "../form-field";
import { useServerForm } from "../use-server-form";
import { AddCard } from "./add-card";
import { IdentityAlert } from "./identity-alert";
import { SecretBox } from "./secret-box";
import { useIdentityAction } from "./use-identity-action";

const AUTH_LABELS = { client_secret_basic: "basic", client_secret_post: "post", none: "public" } as const;

function toInput(client?: AdminOAuthClient): ClientInput {
  return {
    name: client?.client_name ?? "",
    redirectUris: client?.redirect_uris.join("\n") ?? "",
    postLogoutUris: client?.post_logout_redirect_uris.join("\n") ?? "",
    scope: client?.scope ?? "",
    authMethod: client?.token_endpoint_auth_method ?? "client_secret_basic",
    skipConsent: client?.skip_consent ?? false,
    endSession: client?.enable_end_session ?? false,
    disabled: client?.disabled ?? false,
    internal: client?.internal ?? false,
    openToAll: client?.open_to_all ?? false,
    allowedGroupIds: client?.allowed_group_ids ?? [],
  };
}

type FormProps = { client?: AdminOAuthClient; groups: Group[]; onDone: () => void; onSecret: (value: string) => void };

function ClientForm({ client, groups, onDone, onSecret }: FormProps) {
  const t = useTranslations("dashboard.identity");
  const common = useTranslations("dashboard.common");
  const form = useServerForm<ClientInput, IdentityResult<string>>({
    initial: toInput(client),
    validate: validateClient,
    submit: (values) => saveClient(client?.client_id ?? null, values),
    onSuccess: (result) => {
      toast.success(client ? t("clients.saved") : t("clients.created"));
      if (result.ok && result.data) onSecret(result.data);
      form.reset();
      onDone();
    },
  });
  const { values, set, errors } = form;
  const id = client?.client_id ?? "new";

  const area = (key: "redirectUris" | "postLogoutUris", label: string, required = false) => (
    <FormField id={`${id}-${key}`} label={label} required={required} error={errors[key]}>
      <Textarea id={`${id}-${key}`} rows={2} value={values[key]} onChange={(e) => set(key, e.target.value)} aria-invalid={!!errors[key]} />
    </FormField>
  );
  const toggle = (key: "skipConsent" | "endSession" | "disabled", label: string) => (
    <div className="flex items-center gap-3">
      <Switch id={`${id}-${key}`} checked={values[key]} onCheckedChange={(checked) => set(key, checked)} />
      <label htmlFor={`${id}-${key}`} className="cursor-pointer text-sm font-medium">
        {label}
      </label>
    </div>
  );

  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-5">
      <IdentityAlert failure={form.rejected?.ok === false ? form.rejected : null} />
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id={`${id}-name`} label={t("name")} required error={errors.name}>
          <Input id={`${id}-name`} value={values.name} onChange={(e) => set("name", e.target.value)} aria-invalid={!!errors.name} />
        </FormField>
        <FormField id={`${id}-scope`} label={t("clients.scopes")} error={errors.scope}>
          <Input id={`${id}-scope`} value={values.scope} onChange={(e) => set("scope", e.target.value)} aria-invalid={!!errors.scope} />
        </FormField>
        {area("redirectUris", t("clients.redirectUris"), true)}
        {area("postLogoutUris", t("clients.postLogoutUris"))}
        {!client ? (
          <FormField id={`${id}-auth`} label={t("clients.authentication")} required error={errors.authMethod}>
            <EnumSelect
              id={`${id}-auth`}
              value={values.authMethod}
              onChange={(value) => set("authMethod", value)}
              options={CLIENT_AUTH_METHODS.map((value) => ({ value, label: t(`clients.${AUTH_LABELS[value]}`) }))}
              invalid={!!errors.authMethod}
            />
          </FormField>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-6">
        {toggle("skipConsent", t("clients.skipConsent"))}
        {toggle("endSession", t("clients.endSession"))}
        <div className="flex items-center gap-3">
          <Switch
            id={`${id}-internal`}
            checked={values.internal}
            onCheckedChange={(checked) => {
              set("internal", checked);
              // An internal tool is never open to every account.
              if (checked) set("openToAll", false);
            }}
          />
          <label htmlFor={`${id}-internal`} className="cursor-pointer text-sm font-medium">
            {t("clients.internalToggle")}
          </label>
        </div>
        <FormField id={`${id}-openToAll`} label={t("clients.openToAll")} error={errors.openToAll} className="w-auto flex-row items-center gap-3">
          <Switch id={`${id}-openToAll`} checked={values.openToAll} disabled={values.internal} onCheckedChange={(checked) => set("openToAll", checked)} />
        </FormField>
        {client ? toggle("disabled", t("clients.disabled")) : null}
      </div>
      {groups.length && !values.openToAll ? (
        <FormField id={`${id}-group-${groups[0]!.id}`} label={t("clients.allowedGroups")} hint={t("clients.allowedGroupsHint")} error={errors.allowedGroupIds}>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            {groups.map((group) => (
              <div key={group.id} className="flex items-center gap-2">
                <Checkbox
                  id={`${id}-group-${group.id}`}
                  checked={values.allowedGroupIds.includes(group.id)}
                  onCheckedChange={(checked) =>
                    set(
                      "allowedGroupIds",
                      checked === true ? [...values.allowedGroupIds, group.id] : values.allowedGroupIds.filter((value) => value !== group.id),
                    )
                  }
                />
                <label htmlFor={`${id}-group-${group.id}`} className="cursor-pointer font-mono text-xs">
                  {group.slug}
                </label>
              </div>
            ))}
          </div>
        </FormField>
      ) : null}
      <Button type="submit" className="self-end" disabled={form.pending}>
        {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : client ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
        {form.pending ? common("saving") : client ? t("clients.save") : t("clients.create")}
      </Button>
    </form>
  );
}

export function ClientsManager({ clients, groups }: { clients: AdminOAuthClient[]; groups: Group[] }) {
  const t = useTranslations("dashboard.identity");
  const [editing, setEditing] = useState<AdminOAuthClient | null>(null);
  const [rotating, setRotating] = useState<AdminOAuthClient | null>(null);
  const [deleting, setDeleting] = useState<AdminOAuthClient | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const action = useIdentityAction();

  const columns = useMemo<ColumnDef<AdminOAuthClient>[]>(() => {
    const button = (label: string, icon: React.ReactNode, onClick: () => void) => (
      <Button type="button" variant="ghost" size="icon-sm" aria-label={label} title={label} onClick={onClick} disabled={action.pending}>
        {icon}
      </Button>
    );
    return [
      {
        id: "name",
        accessorFn: (client) => client.client_name ?? t("clients.unnamed"),
        header: ({ column }) => <SortHeader column={column}>{t("name")}</SortHeader>,
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium">{row.original.client_name ?? t("clients.unnamed")}</span>
            {row.original.internal ? <Badge variant="outline">{t("clients.internal")}</Badge> : null}
            {row.original.open_to_all ? <Badge variant="outline">{t("clients.openToAll")}</Badge> : null}
            {!row.original.open_to_all && !row.original.allowed_group_ids.length ? <Badge variant="destructive">{t("clients.noAccess")}</Badge> : null}
            {row.original.disabled ? <Badge variant="secondary">{t("clients.disabled")}</Badge> : null}
          </div>
        ),
      },
      {
        accessorKey: "client_id",
        header: ({ column }) => <SortHeader column={column}>{t("clients.clientId")}</SortHeader>,
        cell: ({ row }) => <code className="font-mono text-xs">{row.original.client_id}</code>,
      },
      {
        id: "created_at",
        accessorFn: (client) => client.created_at ?? "",
        header: ({ column }) => <SortHeader column={column}>{t("admins.added")}</SortHeader>,
        cell: ({ row }) => (row.original.created_at ? <DateTime date={row.original.created_at} /> : "-"),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end gap-1">
            {button(t("edit"), <Pencil aria-hidden="true" />, () => setEditing(row.original))}
            {button(t("clients.rotate"), <KeyRound aria-hidden="true" />, () => setRotating(row.original))}
            {button(t("delete"), <Trash2 aria-hidden="true" />, () => setDeleting(row.original))}
          </div>
        ),
      },
    ];
  }, [t, action.pending]);

  return (
    <div className="flex flex-col gap-6">
      <AddCard title={t("clients.new")}>
        <ClientForm groups={groups} onDone={() => {}} onSecret={setSecret} />
      </AddCard>
      <IdentityAlert failure={action.failure} />
      {secret ? <SecretBox key={secret} label={t("clients.secret")} value={secret} /> : null}
      <DataTable columns={columns} data={clients} getRowId={(row) => row.client_id} empty="-" />
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("edit")}</DialogTitle>
            <DialogDescription>{editing?.client_id}</DialogDescription>
          </DialogHeader>
          {editing ? <ClientForm key={editing.client_id} client={editing} groups={groups} onDone={() => setEditing(null)} onSecret={setSecret} /> : null}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!rotating}
        title={t("clients.rotate")}
        body={rotating?.client_name ?? rotating?.client_id ?? ""}
        confirmLabel={t("clients.rotate")}
        onCancel={() => setRotating(null)}
        onConfirm={() => {
          setSecret(null);
          if (rotating)
            action.run(
              () => rotateClientSecret(rotating.client_id),
              t("clients.rotated"),
              (value) => setSecret(value ?? null),
            );
          setRotating(null);
        }}
      />
      <DeleteDialog
        open={!!deleting}
        name={deleting?.client_name ?? deleting?.client_id ?? ""}
        pending={action.pending}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) action.run(() => deleteClient(deleting.client_id), t("clients.deleted"));
          setDeleting(null);
        }}
      />
    </div>
  );
}
