"use client";

import { FileUp, ImageIcon, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Logo } from "./logo";

type Props = {
  id: string;
  value: File | null;
  onChange: (file: File | null) => void;
  accept: readonly string[];
  invalid?: boolean;
};

function formatSize(bytes: number, locale: string) {
  const small = bytes < 1024 * 1024;
  const value = small ? Math.max(1, Math.round(bytes / 1024)) : bytes / 1024 / 1024;
  return new Intl.NumberFormat(locale, { style: "unit", unit: small ? "kilobyte" : "megabyte", maximumFractionDigits: 1 }).format(value);
}

/** Styled picture picker with a thumbnail of the chosen file. */
export function FileField({ id, value, onChange, accept, invalid }: Props) {
  const t = useTranslations("dashboard.file");
  const locale = useLocale();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!value) return setPreview(null);
    const url = URL.createObjectURL(value);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);

  return (
    <div className="flex min-w-0 items-center gap-3">
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept.join(",")}
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onChange(file);
          // Allows choosing the same file again after removing it.
          event.target.value = "";
        }}
      />
      {value ? <Logo key={preview} name={value.name} src={preview} icon={ImageIcon} square className="size-10 border border-border" /> : null}
      <Button type="button" variant="outline" aria-invalid={invalid} onClick={() => inputRef.current?.click()}>
        <FileUp aria-hidden="true" />
        {value ? t("change") : t("choose")}
      </Button>
      {value ? (
        <>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{value.name}</p>
            <p className="text-xs text-muted-foreground">{formatSize(value.size, locale)}</p>
          </div>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t("remove")} title={t("remove")} onClick={() => onChange(null)}>
            <Trash2 aria-hidden="true" />
          </Button>
        </>
      ) : null}
    </div>
  );
}
