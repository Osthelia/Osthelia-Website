"use client";

import { UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { searchAccounts } from "@/actions/identity";
import type { AdminUser } from "@osthelia/id-contract";
import { Logo } from "./logo";
import { SelectField, type SelectOption } from "./select-field";

const toOption = (user: AdminUser): SelectOption => ({
  value: user.id,
  label: user.name,
  description: [user.username, user.email].filter(Boolean).join(" · "),
  icon: <Logo name={user.name} src={null} icon={UserRound} className="size-6" />,
});

/** The one account picker of the dashboard: searches Osthelia accounts by name, username, email or ID. */
export function AccountPicker({ id, value, onChange, invalid }: { id: string; value: string; onChange: (userId: string) => void; invalid?: boolean }) {
  const t = useTranslations("dashboard.accountPicker");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; options: SelectOption[] }>({ query: "", options: [] });
  const [selected, setSelected] = useState<SelectOption | null>(null);
  const search = query.trim();

  useEffect(() => {
    if (!search) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const result = await searchAccounts(search).catch(() => null);
      if (stale) return;
      if (!result?.ok) toast.error(t("failed"));
      setFound({ query: search, options: result?.ok ? (result.data ?? []).map(toOption) : [] });
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [search, t]);

  const results = search && found.query === search ? found.options : [];
  // The chosen account stays listed, so its name shows after the search is cleared.
  const options = selected && value === selected.value && !results.some((option) => option.value === value) ? [selected, ...results] : results;

  return (
    <SelectField
      id={id}
      options={options}
      value={value}
      onValueChange={(next, option) => {
        setSelected(option ?? null);
        onChange(next);
      }}
      onQueryChange={setQuery}
      loading={!!search && found.query !== search}
      searchable
      idle="none"
      invalid={invalid}
      labels={{ placeholder: t("placeholder"), search: t("search"), idle: t("idle") }}
    />
  );
}
