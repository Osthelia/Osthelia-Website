"use client";

import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import type { IdentityResult } from "@/actions/identity";
import { validateAccountId } from "@/lib/identity/validation";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { FormField } from "../form-field";
import { useServerForm } from "../use-server-form";
import { IdentityAlert } from "./identity-alert";

/** Gives something to one account, chosen by its ID (admin rights, group membership). */
export function AccountIdForm({
  id,
  label,
  submitLabel,
  message,
  submit,
  onSaved,
}: {
  id: string;
  label: string;
  submitLabel: string;
  message: string;
  submit: (userId: string) => Promise<IdentityResult<unknown>>;
  onSaved?: () => void;
}) {
  const form = useServerForm<{ userId: string }, IdentityResult<unknown>>({
    initial: { userId: "" },
    validate: ({ userId }) => validateAccountId(userId),
    submit: ({ userId }) => submit(userId),
    onSuccess: () => {
      toast.success(message);
      form.reset();
      onSaved?.();
    },
  });
  return (
    <form onSubmit={form.handleSubmit} noValidate className="flex flex-col gap-4">
      <IdentityAlert failure={form.rejected?.ok === false ? form.rejected : null} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <FormField id={id} label={label} required error={form.errors.userId} className="flex-1">
          <Input id={id} value={form.values.userId} onChange={(event) => form.set("userId", event.target.value)} aria-invalid={!!form.errors.userId} />
        </FormField>
        <Button type="submit" disabled={form.pending}>
          {form.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
