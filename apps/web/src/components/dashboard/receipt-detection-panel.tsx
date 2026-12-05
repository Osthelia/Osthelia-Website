"use client";

import { ScanSearch } from "lucide-react";
import { useTranslations } from "next-intl";
import type { PartyRow } from "@osthelia/db";
import { FOREIGN_CURRENCIES, PAYMENT_METHODS } from "@osthelia/db/options";
import { Badge } from "@osthelia/dashboard-ui/components/badge";
import { Input } from "@osthelia/dashboard-ui/components/input";
import type { DetectableField } from "@/lib/receipts/detect";
import type { FinanceInput } from "@/lib/dashboard/validation";
import { EnumSelect } from "./enum-select";
import { PartySelect } from "./party-select";

/** The slice of the entry form that the panel reads and writes. */
export type FormBinding = {
  values: FinanceInput;
  set: <K extends keyof FinanceInput>(key: K, value: FinanceInput[K]) => void;
  parties: PartyRow[];
};

type Props = {
  form: FormBinding;
  /** Fields the scan found, with their count shown in the header. */
  detected: ReadonlySet<DetectableField>;
  scanning: boolean;
  /** Field under the pointer or focus, its highlight is emphasized on the document. */
  onActiveChange: (field: DetectableField | null) => void;
};

const NOT_EDITED = "receipt-panel";

type RowProps = { field: DetectableField; label: string; detected: boolean; onActiveChange: Props["onActiveChange"]; children: React.ReactNode };

function PanelRow({ field, label, detected, onActiveChange, children }: RowProps) {
  const t = useTranslations("dashboard.finance.redactor");
  return (
    <div
      className="flex flex-col gap-1.5"
      onPointerEnter={() => onActiveChange(field)}
      onPointerLeave={() => onActiveChange(null)}
      onFocusCapture={() => onActiveChange(field)}
      onBlurCapture={() => onActiveChange(null)}
    >
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={`${NOT_EDITED}-${field}`} className="text-sm font-medium">
          {label}
        </label>
        {detected ? <Badge variant="info">{t("detected")}</Badge> : null}
      </div>
      {children}
    </div>
  );
}

/** Every field a receipt can fill, editable in place. Changes go straight to the entry form. */
export function ReceiptDetectionPanel({ form, detected, scanning, onActiveChange }: Props) {
  const t = useTranslations("dashboard.finance");
  const { values, set, parties } = form;

  const input = (field: "documentNumber" | "documentDate" | "amount" | "vat" | "originalAmount", props?: React.ComponentProps<typeof Input>) => (
    <Input id={`${NOT_EDITED}-${field}`} value={values[field]} onChange={(event) => set(field, event.target.value)} {...props} />
  );

  return (
    <aside className="flex flex-col gap-4 lg:max-h-[62vh] lg:overflow-y-auto lg:pr-1" aria-label={t("redactor.panelTitle")}>
      <div className="flex flex-col gap-1">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <ScanSearch className="size-4" aria-hidden="true" />
          {t("redactor.panelTitle")}
        </h3>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {scanning ? t("redactor.scanning") : detected.size > 0 ? t("redactor.found", { count: detected.size }) : t("redactor.nothingFound")}
        </p>
        <p className="text-xs text-muted-foreground">{t("redactor.panelLead")}</p>
      </div>

      <PanelRow field="documentNumber" label={t("fields.documentNumber")} detected={detected.has("documentNumber")} onActiveChange={onActiveChange}>
        {input("documentNumber")}
      </PanelRow>
      <PanelRow field="documentDate" label={t("fields.documentDate")} detected={detected.has("documentDate")} onActiveChange={onActiveChange}>
        {input("documentDate", { type: "date" })}
      </PanelRow>
      <PanelRow field="partyId" label={t("fields.party")} detected={detected.has("partyId")} onActiveChange={onActiveChange}>
        <PartySelect
          key={values.type}
          id={`${NOT_EDITED}-partyId`}
          parties={parties}
          kind={values.type === "income" ? "donor" : values.type === "expense" ? "provider" : ""}
          partyId={values.partyId}
          counterpartyName={values.counterpartyName}
          onChange={(next) => {
            set("partyId", next.partyId);
            set("counterpartyName", next.counterpartyName);
          }}
        />
      </PanelRow>
      <PanelRow field="amount" label={t("fields.amount")} detected={detected.has("amount")} onActiveChange={onActiveChange}>
        {input("amount", { inputMode: "decimal", placeholder: "12,50" })}
      </PanelRow>
      <PanelRow field="vat" label={t("fields.vat")} detected={detected.has("vat")} onActiveChange={onActiveChange}>
        {input("vat", { inputMode: "decimal" })}
      </PanelRow>
      <PanelRow field="originalCurrency" label={t("fields.originalCurrency")} detected={detected.has("originalCurrency")} onActiveChange={onActiveChange}>
        <EnumSelect
          id={`${NOT_EDITED}-originalCurrency`}
          value={values.originalCurrency}
          onChange={(value) => set("originalCurrency", value)}
          options={FOREIGN_CURRENCIES.map((value) => ({ value, label: value }))}
          clearLabel={t("noCurrency")}
        />
      </PanelRow>
      <PanelRow field="originalAmount" label={t("fields.originalAmount")} detected={detected.has("originalAmount")} onActiveChange={onActiveChange}>
        {input("originalAmount", { inputMode: "decimal" })}
      </PanelRow>
      <PanelRow field="paymentMethod" label={t("fields.paymentMethod")} detected={detected.has("paymentMethod")} onActiveChange={onActiveChange}>
        <EnumSelect
          id={`${NOT_EDITED}-paymentMethod`}
          value={values.paymentMethod}
          onChange={(value) => set("paymentMethod", value)}
          options={PAYMENT_METHODS.map((value) => ({ value, label: (t as (key: string) => string)(`paymentMethods.${value}`) }))}
        />
      </PanelRow>
    </aside>
  );
}
