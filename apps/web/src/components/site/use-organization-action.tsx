"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import type { OrganizationResult } from "@/actions/organizations";
import { FormAlert } from "./form-parts";

const KNOWN = [
  "NOT_ORGANIZATION_OWNER",
  "ORGANIZATION_NOT_FOUND",
  "ORGANIZATION_OWNERSHIP_REQUIRED",
  "ROLE_NAME_IS_ALREADY_TAKEN",
  "TOO_MANY_ROLES",
  "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION",
  "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION",
  "INVITATION_NOT_FOUND",
  "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION",
  "EMAIL_VERIFICATION_REQUIRED_BEFORE_ACCEPTING_OR_REJECTING_INVITATION",
] as const;

type Errors = NonNullable<Extract<OrganizationResult, { ok: false }>["errors"]>;

/** Runs an organization change: pending state, success flag and the refusal as an alert. */
export function useOrganizationAction() {
  const t = useTranslations("organizations");
  const [failure, setFailure] = useState<{ code?: string; signedOut?: boolean } | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<OrganizationResult>, onErrors?: (errors: Errors) => void, then?: () => void) {
    setFailure(null);
    setDone(false);
    startTransition(async () => {
      const result = await action().catch((): OrganizationResult => ({ ok: false }));
      if (result.ok) {
        setDone(true);
        return then?.();
      }
      if (result.errors) return onErrors?.(result.errors);
      setFailure(result);
    });
  }

  const known = KNOWN.find((code) => code === failure?.code);
  const alert = failure ? <FormAlert>{failure.signedOut ? t("signedOut") : known ? t(`error.${known}`) : t("failed")}</FormAlert> : null;
  return { run, pending, done, alert };
}
