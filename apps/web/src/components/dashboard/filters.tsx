"use client";

import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { Input } from "@osthelia/dashboard-ui/components/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@osthelia/dashboard-ui/components/select";
import type { TanstackTable } from "@osthelia/dashboard-ui/components/data-table";

/** Text search over every column of the table. */
export function SearchFilter<T>({ table, placeholder }: { table: TanstackTable<T>; placeholder: string }) {
  const t = useTranslations("dashboard.common");
  return (
    <div className="relative w-full sm:max-w-xs">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input
        type="search"
        value={String(table.getState().globalFilter ?? "")}
        onChange={(event) => table.setGlobalFilter(event.target.value)}
        placeholder={placeholder}
        aria-label={t("search")}
        className="pl-8"
      />
    </div>
  );
}

const ALL = "__all";

/** Dropdown filter on one column, compared with strict equality. */
export function SelectFilter<T>({
  table,
  columnId,
  label,
  allLabel,
  options,
}: {
  table: TanstackTable<T>;
  columnId: string;
  label: string;
  allLabel: string;
  options: { value: string; label: string }[];
}) {
  const column = table.getColumn(columnId);
  const current = (column?.getFilterValue() as string | undefined) ?? ALL;
  return (
    <Select value={current} onValueChange={(value) => column?.setFilterValue(value === ALL ? undefined : value)}>
      <SelectTrigger aria-label={label} className="w-full sm:w-48">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{allLabel}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
