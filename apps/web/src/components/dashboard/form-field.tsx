"use client";

import { useTranslations } from "next-intl";
import { Field, FieldError, FieldInfo, FieldLabel } from "@osthelia/dashboard-ui/components/field";
import type { ErrorCode } from "@/lib/dashboard/validation";

type Props = {
  id: string;
  label: string;
  /** Required fields get a red star, optional ones are not labelled. */
  required?: boolean;
  error?: ErrorCode;
  /** Help text, shown in a tooltip on the "i" next to the label. */
  hint?: string;
  children: React.ReactNode;
  className?: string;
};

export function FormField({ id, label, required, error, hint, children, className }: Props) {
  const t = useTranslations("dashboard.errors");
  const common = useTranslations("dashboard.common");
  return (
    <Field data-invalid={error ? true : undefined} className={className}>
      <FieldLabel htmlFor={id}>
        {label}
        {required ? (
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        ) : null}
        {hint ? <FieldInfo label={common("moreInfo")}>{hint}</FieldInfo> : null}
      </FieldLabel>
      {children}
      {error ? <FieldError id={`${id}-error`}>{t(error)}</FieldError> : null}
    </Field>
  );
}
