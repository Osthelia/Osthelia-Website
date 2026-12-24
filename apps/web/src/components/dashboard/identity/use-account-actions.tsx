"use client";

import { ImageOff, KeyRound, LogOut, Mail, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { changeAccountEmail, deleteAccount, removeAccountPicture, resetAccountTwoFactor, revokeAccountSessions, type IdentityResult } from "@/actions/identity";
import { validateEmail } from "@/lib/identity/validation";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@osthelia/dashboard-ui/components/dialog";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { ConfirmDialog } from "../confirm-dialog";
import { FormField } from "../form-field";
import { useServerForm } from "../use-server-form";
import { IdentityAlert } from "./identity-alert";
import { useIdentityAction } from "./use-identity-action";

type Target = { id: string; email: string };
type Pending = { title: string; user: Target; run: () => Promise<IdentityResult<unknown>>; message: string; then?: () => void };

function EmailForm({ user, onDone }: { user: Target; onDone: () => void }) {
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

/** The actions on an account, shared by the list and the account page: buttons to list, their dialogs and their refusal. */
export function useAccountActions({ onDeleted }: { onDeleted?: () => void } = {}) {
  const t = useTranslations("dashboard.identity");
  const [changing, setChanging] = useState<Target | null>(null);
  const [confirming, setConfirming] = useState<Pending | null>(null);
  const action = useIdentityAction();

  function items(user: Target) {
    const ask = (title: string, run: Pending["run"], message: string, then?: () => void) => setConfirming({ title, user, run, message, then });
    return [
      { label: t("accounts.changeEmail"), Icon: Mail, onClick: () => setChanging(user) },
      {
        label: t("accounts.resetTwoFactor"),
        Icon: KeyRound,
        onClick: () => ask(t("accounts.resetTwoFactor"), () => resetAccountTwoFactor(user.id), t("accounts.twoFactorReset")),
      },
      {
        label: t("accounts.revokeSessions"),
        Icon: LogOut,
        onClick: () => ask(t("accounts.revokeSessions"), () => revokeAccountSessions(user.id), t("accounts.sessionsRevoked")),
      },
      {
        label: t("accounts.removePicture"),
        Icon: ImageOff,
        onClick: () => ask(t("accounts.removePicture"), () => removeAccountPicture(user.id), t("accounts.pictureRemoved")),
      },
      { label: t("delete"), Icon: Trash2, onClick: () => ask(t("delete"), () => deleteAccount(user.id), t("accounts.deleted"), onDeleted) },
    ];
  }

  const dialogs = (
    <>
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
          if (confirming) action.run(confirming.run, confirming.message, confirming.then);
          setConfirming(null);
        }}
      />
    </>
  );

  return { items, dialogs, pending: action.pending, failure: action.failure };
}
