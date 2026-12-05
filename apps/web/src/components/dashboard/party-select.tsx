"use client";

import { useMemo } from "react";
import type { PartyRow } from "@osthelia/db";
import type { PartyKindValue } from "@osthelia/db/options";
import { SelectField, type SelectOption } from "./select-field";

type Props = {
  id: string;
  parties: PartyRow[];
  /** Only this kind is listed, every party when empty. The chosen party always stays listed. */
  kind: PartyKindValue | "";
  partyId: string;
  counterpartyName: string;
  onChange: (value: { partyId: string; counterpartyName: string }) => void;
  invalid?: boolean;
};

/** The one provider and donor picker: a listed party, or a free text name when it is not in the list. */
export function PartySelect({ id, parties, kind, partyId, counterpartyName, onChange, invalid }: Props) {
  const options = useMemo<SelectOption[]>(
    () =>
      parties
        .filter((party) => !kind || party.kind === kind || party.id === partyId)
        .map((party) => ({
          value: party.id,
          label: party.name,
          description: party.website ?? party.email ?? undefined,
          keywords: [party.website, party.email, party.taxId].filter((word): word is string => !!word),
          href: party.website ?? undefined,
        })),
    [parties, kind, partyId],
  );

  return (
    <SelectField
      id={id}
      options={options}
      value={partyId || counterpartyName}
      onValueChange={(value, option) => onChange(option ? { partyId: value, counterpartyName: "" } : { partyId: "", counterpartyName: value })}
      allowCustom
      invalid={invalid}
    />
  );
}
