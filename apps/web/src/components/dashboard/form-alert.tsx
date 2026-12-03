"use client";

import { CircleAlert } from "lucide-react";
import { useTranslations } from "next-intl";

/** Banner for failures that are not tied to one field. */
export function FormAlert({ failure, hasFieldErrors }: { failure: "disabled" | "notFound" | "failed" | null; hasFieldErrors?: boolean }) {
  const t = useTranslations("dashboard.formAlert");
  const message = failure ? t(failure) : hasFieldErrors ? t("fields") : null;
  if (!message) return null;
  return (
    <div role="alert" className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
      <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
      {message}
    </div>
  );
}
