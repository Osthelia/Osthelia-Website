"use client";

import { useTranslations } from "next-intl";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@osthelia/dashboard-ui/components/select";

// The select component cannot hold an empty value, this stands for "nothing chosen".
const NONE = "__none";

type Props = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  invalid?: boolean;
  /** Adds a first entry that clears the value, with this label. */
  clearLabel?: string;
  disabled?: boolean;
};

/** Styled dropdown over a short fixed list, for form fields. */
export function EnumSelect({ id, value, onChange, options, invalid, clearLabel, disabled }: Props) {
  const common = useTranslations("dashboard.common");
  return (
    <Select value={value === "" && clearLabel ? NONE : value} onValueChange={(next) => onChange(next === NONE ? "" : next)} disabled={disabled}>
      <SelectTrigger id={id} className="w-full" aria-invalid={invalid}>
        <SelectValue placeholder={common("choose")} />
      </SelectTrigger>
      <SelectContent>
        {clearLabel ? <SelectItem value={NONE}>{clearLabel}</SelectItem> : null}
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
