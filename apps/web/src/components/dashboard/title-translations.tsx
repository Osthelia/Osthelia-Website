"use client";

import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { localeInfo } from "@/i18n/routing";
import { TRANSLATED_LOCALES, type FieldErrors } from "@/lib/dashboard/validation";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { FieldGroup } from "@osthelia/dashboard-ui/components/field";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { FormField } from "./form-field";

type Props = { id: string; values: Record<string, string>; errors: FieldErrors; onChange: (values: Record<string, string>) => void };

/** Titles in the languages other than French and English, folded by default. */
export function TitleTranslations({ id, values, errors, onChange }: Props) {
  const t = useTranslations("dashboard.carbon");
  const [open, setOpen] = useState(false);
  const shown = open || TRANSLATED_LOCALES.some((locale) => errors[`title_${locale}`]);

  return (
    <div className="flex flex-col gap-4">
      <Button type="button" variant="outline" className="self-start" aria-expanded={shown} onClick={() => setOpen(!shown)}>
        <ChevronDown className={shown ? "rotate-180" : undefined} aria-hidden="true" />
        {t("translations")}
      </Button>
      {shown ? (
        <FieldGroup className="grid gap-5 sm:grid-cols-2">
          {TRANSLATED_LOCALES.map((locale) => (
            <FormField
              key={locale}
              id={`${id}-title-${locale}`}
              label={t("fields.titleTranslation", { language: localeInfo(locale).name })}
              hint={t("hints.titleTranslation")}
              error={errors[`title_${locale}`]}
            >
              <Input
                id={`${id}-title-${locale}`}
                lang={locale}
                dir="auto"
                value={values[locale] ?? ""}
                onChange={(e) => onChange({ ...values, [locale]: e.target.value })}
                aria-invalid={!!errors[`title_${locale}`]}
              />
            </FormField>
          ))}
        </FieldGroup>
      ) : null}
    </div>
  );
}
