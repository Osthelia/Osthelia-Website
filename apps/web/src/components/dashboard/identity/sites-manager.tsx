"use client";

import { KeyRound, Loader2, Pencil, Plus, Save, Webhook } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { rotateServiceKey, rotateWebhookSecret, saveSite, type IdentityResult } from "@/actions/identity";
import { COLOR_KEYS, LEGAL_LINK_KEYS, PAGE_URL_KEYS, validateSite, type SiteInput } from "@/lib/identity/validation";
import type { AdminSite } from "@osthelia/id-contract";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { Textarea } from "@osthelia/dashboard-ui/components/textarea";
import { ConfirmDialog } from "../confirm-dialog";
import { FormField, FormSection } from "../form-field";
import { useServerForm } from "../use-server-form";
import { AddCard } from "./add-card";
import { IdentityAlert } from "./identity-alert";
import { SecretBox } from "./secret-box";
import { useIdentityAction } from "./use-identity-action";

const BRANDING_KEYS = ["logoUrl", ...COLOR_KEYS] as const;

const pick = (keys: readonly string[], values: Record<string, string> = {}) => Object.fromEntries(keys.map((key) => [key, values[key] ?? ""]));

function toInput(site?: AdminSite): SiteInput {
  return {
    name: site?.name ?? "",
    slug: site?.slug ?? "",
    host: site?.host ?? "",
    homeUrl: site?.home_url ?? "",
    emailFrom: site?.email_from ?? "",
    defaultLocale: site?.default_locale ?? "en",
    locales: site?.locales.join("\n") ?? "",
    redirectOrigins: site?.allowed_redirect_origins.join("\n") ?? "",
    webhookUrl: site?.webhook_url ?? "",
    serviceScopes: site?.service_scopes.join("\n") ?? "",
    pageUrls: pick(PAGE_URL_KEYS, site?.page_urls),
    legalLinks: pick(LEGAL_LINK_KEYS, site?.legal_links),
    branding: pick(BRANDING_KEYS, site?.email_branding),
  };
}

function SiteForm({ site, onDone }: { site?: AdminSite; onDone: () => void }) {
  const t = useTranslations("dashboard.identity");
  const common = useTranslations("dashboard.common");
  const centralSlug = site?.slug === "osthelia";
  const form = useServerForm<SiteInput, IdentityResult<unknown>>({
    initial: toInput(site),
    validate: (values) => validateSite(values, { centralSlug }),
    submit: (values) => saveSite(site?.id ?? null, values),
    onSuccess: () => {
      toast.success(site ? t("sites.saved") : t("sites.created"));
      form.reset();
      onDone();
    },
  });
  const { values, set, errors } = form;
  const id = site?.id ?? "new";

  type TextKey = "name" | "slug" | "host" | "homeUrl" | "emailFrom" | "defaultLocale" | "webhookUrl";
  const field = (key: TextKey, label: string, required = false, disabled = false, hint?: string) => (
    <FormField id={`${id}-${key}`} label={label} required={required} error={errors[key]} hint={hint}>
      <Input id={`${id}-${key}`} value={values[key]} disabled={disabled} onChange={(e) => set(key, e.target.value)} aria-invalid={!!errors[key]} />
    </FormField>
  );
  const area = (key: "locales" | "redirectOrigins" | "serviceScopes", label: string) => (
    <FormField id={`${id}-${key}`} label={label} error={errors[key]}>
      <Textarea id={`${id}-${key}`} rows={2} value={values[key]} onChange={(e) => set(key, e.target.value)} aria-invalid={!!errors[key]} />
    </FormField>
  );
  const option = (group: "pageUrls" | "legalLinks" | "branding", key: string, label: string, hint?: string) => (
    <FormField key={key} id={`${id}-${group}-${key}`} label={label} error={errors[`${group}.${key}`]} hint={hint}>
      <Input
        id={`${id}-${group}-${key}`}
        value={values[group][key] ?? ""}
        onChange={(e) => set(group, { ...values[group], [key]: e.target.value })}
        aria-invalid={!!errors[`${group}.${key}`]}
      />
    </FormField>
  );

  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-5">
      <IdentityAlert failure={form.rejected?.ok === false ? form.rejected : null} />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {field("name", t("name"), true)}
        {field("slug", t("slug"), true, centralSlug, centralSlug ? t("sites.centralSlug") : undefined)}
        {field("host", t("sites.host"), true)}
        {field("homeUrl", t("sites.homeUrl"), true)}
        {field("emailFrom", t("sites.emailFrom"), true)}
        {field("defaultLocale", t("sites.defaultLocale"), true)}
        {field("webhookUrl", t("sites.webhookUrl"))}
        {area("locales", t("sites.locales"))}
        {area("redirectOrigins", t("sites.redirectOrigins"))}
        {area("serviceScopes", t("sites.serviceScopes"))}
      </div>
      <FormSection title={t("sites.pageUrls")}>
        {PAGE_URL_KEYS.map((key) => {
          const name = key === "organizationInvitation" ? "invitation" : key;
          return option("pageUrls", key, t(`sites.${name}`), t(`sites.${name}Hint`));
        })}
      </FormSection>
      <FormSection title={t("sites.legalLinks")}>{LEGAL_LINK_KEYS.map((key) => option("legalLinks", key, t(`sites.${key}`)))}</FormSection>
      <FormSection title={t("sites.branding")}>
        {BRANDING_KEYS.map((key) => option("branding", key, t(`sites.${key}`), key === "logoUrl" ? t("sites.logoUrlHint") : t("sites.hexHint")))}
      </FormSection>
      <Button type="submit" className="self-end" disabled={form.pending}>
        {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : site ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
        {form.pending ? common("saving") : site ? t("sites.save") : t("sites.create")}
      </Button>
    </form>
  );
}

type Rotation = { site: AdminSite; kind: "key" | "webhook" };

export function SitesManager({ sites }: { sites: AdminSite[] }) {
  const t = useTranslations("dashboard.identity");
  const [editing, setEditing] = useState<AdminSite | null>(null);
  const [rotating, setRotating] = useState<Rotation | null>(null);
  const [secret, setSecret] = useState<{ label: string; value: string } | null>(null);
  const action = useIdentityAction();

  const columns = useMemo<ColumnDef<AdminSite>[]>(() => {
    const button = (label: string, icon: React.ReactNode, onClick: () => void) => (
      <Button type="button" variant="ghost" size="icon-sm" aria-label={label} title={label} onClick={onClick} disabled={action.pending}>
        {icon}
      </Button>
    );
    return [
      { accessorKey: "name", header: ({ column }) => <SortHeader column={column}>{t("name")}</SortHeader> },
      { accessorKey: "slug", header: ({ column }) => <SortHeader column={column}>{t("slug")}</SortHeader> },
      { accessorKey: "host", header: ({ column }) => <SortHeader column={column}>{t("sites.host")}</SortHeader> },
      {
        accessorKey: "has_service_key",
        header: ({ column }) => <SortHeader column={column}>{t("sites.secrets")}</SortHeader>,
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1.5">
            <Badge variant={row.original.has_service_key ? "success" : "secondary"}>
              {row.original.has_service_key ? t("sites.keySet") : t("sites.keyNotSet")}
            </Badge>
            <Badge variant={row.original.has_webhook_secret ? "success" : "secondary"}>
              {row.original.has_webhook_secret ? t("sites.webhookSet") : t("sites.webhookNotSet")}
            </Badge>
          </div>
        ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end gap-1">
            {button(t("edit"), <Pencil aria-hidden="true" />, () => setEditing(row.original))}
            {button(t("sites.rotateKey"), <KeyRound aria-hidden="true" />, () => setRotating({ site: row.original, kind: "key" }))}
            {button(t("sites.rotateWebhook"), <Webhook aria-hidden="true" />, () => setRotating({ site: row.original, kind: "webhook" }))}
          </div>
        ),
      },
    ];
  }, [t, action.pending]);

  function rotate({ site, kind }: Rotation) {
    setSecret(null);
    const label = `${site.name} : ${kind === "key" ? t("sites.newKey") : t("sites.newWebhook")}`;
    action.run(
      () => (kind === "key" ? rotateServiceKey(site.id) : rotateWebhookSecret(site.id)),
      kind === "key" ? t("sites.keyRotated") : t("sites.webhookRotated"),
      (value) => value && setSecret({ label, value }),
    );
  }

  const rotateLabel = rotating ? t(rotating.kind === "key" ? "sites.rotateKey" : "sites.rotateWebhook") : "";

  return (
    <div className="flex flex-col gap-6">
      <AddCard title={t("sites.new")}>
        <SiteForm onDone={() => {}} />
      </AddCard>
      <IdentityAlert failure={action.failure} />
      {secret ? <SecretBox key={secret.value} {...secret} /> : null}
      <DataTable columns={columns} data={sites} getRowId={(row) => row.id} empty="-" />
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{t("edit")}</DialogTitle>
            <DialogDescription>{editing?.host}</DialogDescription>
          </DialogHeader>
          {editing ? <SiteForm key={editing.id} site={editing} onDone={() => setEditing(null)} /> : null}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!rotating}
        title={rotateLabel}
        body={t("sites.rotateNote")}
        confirmLabel={rotateLabel}
        onCancel={() => setRotating(null)}
        onConfirm={() => {
          if (rotating) rotate(rotating);
          setRotating(null);
        }}
      />
    </div>
  );
}
