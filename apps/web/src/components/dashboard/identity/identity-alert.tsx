"use client";

import { CircleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import type { IdentityFailure } from "@/actions/identity";
import { SignInAgain } from "../sign-in-again";

const KNOWN = [
  "NOT_ADMIN",
  "TWO_FACTOR_REQUIRED",
  "ADMIN_TWO_FACTOR_REQUIRED",
  "UNAUTHORIZED",
  "USER_NOT_FOUND",
  "USER_ALREADY_EXISTS",
  "NOT_FOUND",
  "GROUP_ALREADY_EXISTS",
  "GROUP_NOT_FOUND",
  "GROUP_MEMBER_TWO_FACTOR_REQUIRED",
  "VALIDATION_ERROR",
  "RATE_LIMITED",
  "ORGANIZATION_OWNERSHIP_REQUIRED",
  "ORGANIZATION_ALREADY_CLAIMED",
  "invalid_client_metadata",
  "invalid_scope",
] as const;

/** What Osthelia ID refused, with a way to sign in again when the session is too old to make changes. */
export function IdentityAlert({ failure }: { failure: IdentityFailure | null }) {
  const t = useTranslations("dashboard.identity");
  if (!failure || failure.errors) return null;
  const known = KNOWN.find((code) => code === failure.code);
  return (
    <div role="alert" className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
      <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
      {failure.code === "SESSION_NOT_FRESH" ? <SignInAgain /> : <span>{known ? t(`error.${known}`) : t("genericError")}</span>}
    </div>
  );
}
