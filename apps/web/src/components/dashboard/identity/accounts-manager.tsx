"use client";

import { KeyRound, LogOut, Mail, Search, ShieldCheck, ShieldOff, Trash2, UserX } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { changeAccountEmail, deleteAccount, resetAccountTwoFactor, revokeAccountSessions, type IdentityResult } from "@/actions/identity";
import { usePathname, useRouter } from "@/i18n/navigation";
import { validateEmail } from "@/lib/identity/validation";
import type { AdminUser } from "@osthelia/id-contract";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { DataTable, SortHeader, type ColumnDef } from "@osthelia/dashboard-ui/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { ConfirmDialog } from "../confirm-dialog";
import { DateTime } from "../date-time";
import { FormField } from "../form-field";
import { useServerForm } from "../use-server-form";
import { IdentityAlert } from "./identity-alert";
import { useIdentityAction } from "./use-identity-action";

type Pending = { title: string; user: AdminUser; run: () => Promise<IdentityResult<unknown>>; message: string };

function EmailForm({ user, onDone }: { user: AdminUser; onDone: () => void }) {
  const t = useTranslations("dashboard.identity");
  const form = useServerForm<{ email: string }, IdentityResult<unknown>>({
    initial: { email: "" },
    validate: ({ email }) => validateEmail(email),
    submit: ({ email }) => changeAccountEmail(user.id, email),
    onSuccess: () => {
      toast.success(t("accounts.emailChanged"));
      onDone();
    },
  });
  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-4">
      <IdentityAlert failure={form.rejected?.ok === false ? form.rejected : null} />
      <FormField id="new-email" label={t("accounts.newEmail")} required error={form.errors.email}>
        <Input
          id="new-email"
          type="email"
          value={form.values.email}
          onChange={(event) => form.set("email", event.target.value)}
          aria-invalid={!!form.errors.email}
        />
      </FormField>
      <Button type="submit" className="self-end" disabled={form.pending}>
        {t("accounts.saveEmail")}
      </Button>
    </form>
  );
}

export function AccountsManager({ users, query }: { users: AdminUser[]; query: string }) {
  const t = useTranslations("dashboard.identity");
  const router = useRouter();
  const pathname = usePathname();
  const [searching, startSearch] = useTransition();
  const [changing, setChanging] = useState<AdminUser | null>(null);
  const [confirming, setConfirming] = useState<Pending | null>(null);
  const action = useIdentityAction();

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("query") ?? "").trim();
    startSearch(() => router.push(value ? `${pathname}?query=${encodeURIComponent(value)}` : pathname));
  }

  const columns = useMemo<ColumnDef<AdminUser>[]>(() => {
    const ask = (title: string, user: AdminUser, run: Pending["run"], message: string) => setConfirming({ title, user, run, message });
    const button = (label: string, icon: React.ReactNode, onClick: () => void) => (
      <Button type="button" variant="ghost" size="icon-sm" aria-label={label} title={label} onClick={onClick} disabled={action.pending}>
        {icon}
      </Button>
    );
    return [
      { accessorKey: "name", header: ({ column }) => <SortHeader column={column}>{t("name")}</SortHeader> },
      { id: "username", accessorFn: (user) => user.username ?? "-", header: ({ column }) => <SortHeader column={column}>{t("username")}</SortHeader> },
      {
        accessorKey: "email",
        header: ({ column }) => <SortHeader column={column}>{t("email")}</SortHeader>,
        cell: ({ row }) => (
          <span>
            {row.original.email} {!row.original.email_verified ? <span className="text-muted-foreground">{t("accounts.unverified")}</span> : null}
          </span>
        ),
      },
      {
        accessorKey: "osthelia_admin",
        header: ({ column }) => <SortHeader column={column}>{t("role")}</SortHeader>,
        cell: ({ row }) => (
          <Badge variant={row.original.osthelia_admin ? "success" : "secondary"}>
            {row.original.osthelia_admin ? t("accounts.admin") : t("accounts.user")}
          </Badge>
        ),
      },
      {
        accessorKey: "two_factor_enabled",
        header: ({ column }) => <SortHeader column={column}>{t("twoFactor")}</SortHeader>,
        cell: ({ row }) => {
          const enabled = row.original.two_factor_enabled;
          const label = enabled ? t("accounts.twoFactorOn") : t("accounts.twoFactorOff");
          return (
            <span role="img" aria-label={label} title={label}>
              {enabled ? <ShieldCheck className="size-4 text-primary" /> : <ShieldOff className="size-4 text-muted-foreground" />}
            </span>
          );
        },
      },
      {
        accessorKey: "created_at",
        header: ({ column }) => <SortHeader column={column}>{t("accounts.joined")}</SortHeader>,
        cell: ({ row }) => <DateTime date={row.original.created_at} />,
      },
      {
        accessorKey: "id",
        header: ({ column }) => <SortHeader column={column}>{t("accountId")}</SortHeader>,
        cell: ({ row }) => <code className="font-mono text-xs">{row.original.id}</code>,
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("actions")}</span>,
        enableSorting: false,
        cell: ({ row }) => {
          const user = row.original;
          return (
            <div className="flex justify-end gap-1">
              {button(t("accounts.changeEmail"), <Mail aria-hidden="true" />, () => setChanging(user))}
              {button(t("accounts.resetTwoFactor"), <KeyRound aria-hidden="true" />, () =>
                ask(t("accounts.resetTwoFactor"), user, () => resetAccountTwoFactor(user.id), t("accounts.twoFactorReset")),
              )}
              {button(t("accounts.revokeSessions"), <LogOut aria-hidden="true" />, () =>
                ask(t("accounts.revokeSessions"), user, () => revokeAccountSessions(user.id), t("accounts.sessionsRevoked")),
              )}
              {button(t("delete"), <Trash2 aria-hidden="true" />, () => ask(t("delete"), user, () => deleteAccount(user.id), t("accounts.deleted")))}
            </div>
          );
        },
      },
    ];
  }, [t, action.pending]);

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={search} role="search" className="flex flex-col gap-2 sm:flex-row">
        <Input
          name="query"
          type="search"
          defaultValue={query}
          placeholder={t("accounts.searchLabel")}
          aria-label={t("accounts.searchLabel")}
          className="sm:max-w-md"
        />
        <Button type="submit" variant="outline" disabled={searching}>
          <Search aria-hidden="true" />
          {t("accounts.search")}
        </Button>
      </form>
      <IdentityAlert failure={action.failure} />
      <DataTable columns={columns} data={users} getRowId={(row) => row.id} empty={<EmptyAccounts label={t("accounts.none")} />} />
      <Dialog open={!!changing} onOpenChange={(open) => !open && setChanging(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("accounts.changeEmail")}</DialogTitle>
            <DialogDescription>{changing?.email}</DialogDescription>
          </DialogHeader>
          {changing ? <EmailForm key={changing.id} user={changing} onDone={() => setChanging(null)} /> : null}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!confirming}
        title={confirming?.title ?? ""}
        body={confirming?.user.email ?? ""}
        confirmLabel={confirming?.title ?? ""}
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          if (confirming) action.run(confirming.run, confirming.message);
          setConfirming(null);
        }}
      />
    </div>
  );
}

function EmptyAccounts({ label }: { label: string }) {
  return (
    <span className="flex items-center justify-center gap-2">
      <UserX className="size-4" aria-hidden="true" />
      {label}
    </span>
  );
}
