"use client";

import { useTranslations } from "next-intl";
import { Combobox, type ComboboxLabels, type ComboboxOption } from "@osthelia/dashboard-ui/components/combobox";

export type { ComboboxOption as SelectOption };

type Props = Omit<React.ComponentProps<typeof Combobox>, "labels"> & {
  /** Overrides the default texts (a more specific placeholder, for example). */
  labels?: Partial<ComboboxLabels>;
};

/** The one select of the dashboard: plain list, search, custom entry, icons and link are all options of this component. */
export function SelectField({ labels, ...props }: Props) {
  const t = useTranslations("dashboard.select");
  return (
    <Combobox
      {...props}
      labels={{
        placeholder: t("placeholder"),
        search: t("search"),
        empty: t("empty"),
        idle: t("idle"),
        loading: t("loading"),
        custom: t("custom"),
        customPlaceholder: t("customPlaceholder"),
        backToList: t("backToList"),
        openLink: t("openLink"),
        ...labels,
      }}
    />
  );
}
