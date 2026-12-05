"use client";

import { ExternalLink, FileCheck2, FileUp, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { MAX_RECEIPT_BYTES, ORIGINAL_MIMES } from "@/lib/receipts/files";
import type { Detection } from "@/lib/receipts/detect";
import type { FormBinding } from "./receipt-detection-panel";
import { ReceiptRedactor, type Mask } from "./receipt-redactor";

export type ReceiptDraft = {
  original: File | null;
  /** Flattened public copy, null until the file has been anonymized. */
  anonymized: Blob | null;
  masks: Mask[];
  /** What the scan found in the file, null until it has run. */
  detections: Detection[] | null;
};

export const EMPTY_RECEIPT: ReceiptDraft = { original: null, anonymized: null, masks: [], detections: null };

type Props = {
  id: string;
  value: ReceiptDraft;
  onChange: (value: ReceiptDraft) => void;
  /** Receipt already stored for the entry being edited. */
  stored?: { entryId: string; name: string } | null;
  invalid?: boolean;
  form: FormBinding;
  /** Fills the empty fields of the entry with what the scan found. */
  onDetected: (detections: Detection[]) => void;
};

const formatSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Picks the receipt and sends it through the redactor, so the public copy is always an anonymized image. */
export function ReceiptField({ id, value, onChange, stored, invalid, form, onDetected }: Props) {
  const t = useTranslations("dashboard.finance.receipt");
  const inputRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [rejected, setRejected] = useState<"invalidFileType" | "fileTooLarge" | null>(null);

  function pick(file: File | undefined) {
    if (!file) return;
    if (!(ORIGINAL_MIMES as readonly string[]).includes(file.type)) return setRejected("invalidFileType");
    if (file.size > MAX_RECEIPT_BYTES) return setRejected("fileTooLarge");
    setRejected(null);
    onChange({ ...EMPTY_RECEIPT, original: file });
    setEditing(true);
  }

  return (
    <div className="flex flex-col gap-3">
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={ORIGINAL_MIMES.join(",")}
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          pick(event.target.files?.[0]);
          // Allows choosing the same file again after removing it.
          event.target.value = "";
        }}
      />

      {value.original ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-input bg-card px-3.5 py-2.5" aria-invalid={invalid}>
          <FileCheck2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{value.original.name}</p>
            <p className="text-xs text-muted-foreground">{formatSize(value.original.size)}</p>
          </div>
          {value.anonymized ? (
            <Badge variant="success">
              <ShieldCheck aria-hidden="true" />
              {t("anonymized", { count: value.masks.length })}
            </Badge>
          ) : (
            <Badge variant="warning">
              <ShieldAlert aria-hidden="true" />
              {t("toAnonymize")}
            </Badge>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
            {value.anonymized ? t("review") : t("anonymize")}
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t("remove")} title={t("remove")} onClick={() => onChange(EMPTY_RECEIPT)}>
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" aria-invalid={invalid} onClick={() => inputRef.current?.click()}>
            <FileUp aria-hidden="true" />
            {stored ? t("replace") : t("choose")}
          </Button>
          {stored ? (
            <a
              href={`/api/dashboard/receipts/${stored.entryId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-w-0 items-center gap-1.5 text-sm text-primary underline-offset-4 hover:underline"
            >
              <span className="truncate">{stored.name}</span>
              <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
            </a>
          ) : null}
        </div>
      )}

      <p className="text-xs text-muted-foreground">{t("rules")}</p>
      {rejected ? (
        <p role="alert" className="text-sm text-destructive">
          {t(rejected)}
        </p>
      ) : null}

      <ReceiptRedactor
        file={value.original}
        open={editing && !!value.original}
        masks={value.masks}
        onMasksChange={(masks) => onChange({ ...value, masks, anonymized: null })}
        onOpenChange={setEditing}
        onApply={(image) => onChange({ ...value, anonymized: image })}
        detections={value.detections}
        onScanned={(detections) => {
          onChange({ ...value, detections });
          onDetected(detections);
        }}
        form={form}
      />
    </div>
  );
}
