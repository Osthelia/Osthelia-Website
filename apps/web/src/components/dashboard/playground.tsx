"use client";

import { CrownIcon, GraduationCapIcon, ShieldIcon, SwordsIcon, WindIcon, ZapIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { filterOptions } from "@osthelia/dashboard-ui/components/combobox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";
import { COUNTRIES, PLAYERS, ROLES, SUGGESTED_PLAYERS, TEAMS_DATA, VLR_URL, type Player, type Role } from "@/lib/dashboard/playground-data";
import { PlaygroundComponents } from "./playground-components";
import { FormField } from "./form-field";
import { OptionFlag, OptionLogo } from "./option-icons";
import { SelectField, type SelectOption } from "./select-field";

const ROLE_ICONS: Record<Role, React.ReactNode> = {
  duelist: <SwordsIcon />,
  controller: <WindIcon />,
  initiator: <ZapIcon />,
  sentinel: <ShieldIcon />,
  coach: <GraduationCapIcon />,
};

function playerOption(player: Player, teamLabel: string, vlrLabel: string): SelectOption {
  return {
    value: player.id,
    label: player.name,
    description: `${player.id} · ${vlrLabel} ${player.vlrId} · ${player.team}`,
    keywords: [player.id, player.vlrId, `${vlrLabel} ${player.vlrId}`, player.team, teamLabel],
    href: VLR_URL(player.vlrId),
  };
}

function Demo({ title, lead, children, value }: { title: string; lead: string; children: React.ReactNode; value: string }) {
  const t = useTranslations("dashboard.playground");
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{lead}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {children}
        <p className="text-xs text-muted-foreground">
          {t("value")} <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">{value === "" ? "-" : value}</code>
        </p>
      </CardContent>
    </Card>
  );
}

export function Playground() {
  const t = useTranslations("dashboard.playground");
  const locale = useLocale();

  const [role, setRole] = useState("");
  const [country, setCountry] = useState("FR");
  const [localPlayer, setLocalPlayer] = useState("");
  const [remotePlayer, setRemotePlayer] = useState("");
  const [team, setTeam] = useState("");
  const [roleCustom, setRoleCustom] = useState("");
  const [teamCustom, setTeamCustom] = useState("");

  const roles = useMemo<SelectOption[]>(() => ROLES.map((value) => ({ value, label: t(`roles.${value}`), icon: ROLE_ICONS[value] })), [t]);
  const roleIcons = useMemo<SelectOption[]>(() => [...roles, { value: "captain", label: t("roles.captain"), icon: <CrownIcon /> }], [roles, t]);

  const countries = useMemo<SelectOption[]>(
    () =>
      COUNTRIES.map((c) => {
        const label = locale === "fr" ? c.fr : c.en;
        return { value: c.code, label, description: c.code, keywords: [c.fr, c.en], icon: <OptionFlag code={c.code} /> };
      }),
    [locale],
  );

  const players = useMemo(() => PLAYERS.map((p) => playerOption(p, t("team"), "VLR")), [t]);
  const suggested = useMemo(() => SUGGESTED_PLAYERS.map((p) => playerOption(p, t("team"), "VLR")), [t]);

  const teams = useMemo<SelectOption[]>(
    () => TEAMS_DATA.map((x) => ({ value: x.slug, label: x.name, description: `@${x.slug}`, href: x.href, icon: <OptionLogo name={x.name} src={x.logo} /> })),
    [],
  );

  // Simulated server search: the delay shows the loading indicator, the latest query wins.
  const [remoteOptions, setRemoteOptions] = useState<SelectOption[]>([]);
  const [loading, setLoading] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function searchRemote(query: string) {
    clearTimeout(timer.current);
    if (query.trim() === "") {
      setRemoteOptions([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    timer.current = setTimeout(() => {
      setRemoteOptions(filterOptions(players, query).slice(0, 20));
      setLoading(false);
    }, 600);
  }

  return (
    <div className="flex flex-col gap-8">
      <PlaygroundComponents />
      <div className="grid gap-6 xl:grid-cols-2">
        <Demo title={t("plain.title")} lead={t("plain.lead")} value={role}>
          <FormField id="pg-role" label={t("role")} required>
            <SelectField id="pg-role" options={roles} value={role} onValueChange={setRole} searchable={false} />
          </FormField>
        </Demo>

        <Demo title={t("flags.title")} lead={t("flags.lead")} value={country}>
          <FormField id="pg-country" label={t("country")} required>
            <SelectField id="pg-country" options={countries} value={country} onValueChange={setCountry} />
          </FormField>
        </Demo>

        <Demo title={t("players.title")} lead={t("players.lead")} value={localPlayer}>
          <FormField id="pg-player" label={t("player")} required>
            <SelectField
              id="pg-player"
              options={players}
              idleOptions={suggested}
              value={localPlayer}
              onValueChange={setLocalPlayer}
              labels={{ search: t("players.search"), placeholder: t("players.placeholder") }}
            />
          </FormField>
        </Demo>

        <Demo title={t("remote.title")} lead={t("remote.lead")} value={remotePlayer}>
          <FormField id="pg-remote" label={t("player")} required>
            <SelectField
              id="pg-remote"
              options={remoteOptions}
              idle="none"
              value={remotePlayer}
              onValueChange={setRemotePlayer}
              onQueryChange={searchRemote}
              loading={loading}
              labels={{ search: t("players.search"), placeholder: t("players.placeholder") }}
            />
          </FormField>
        </Demo>

        <Demo title={t("logos.title")} lead={t("logos.lead")} value={team}>
          <FormField id="pg-team" label={t("teamLabel")} required>
            <SelectField id="pg-team" options={teams} value={team} onValueChange={setTeam} labels={{ placeholder: t("teamPlaceholder") }} />
          </FormField>
        </Demo>

        <Demo title={t("custom.title")} lead={t("custom.lead")} value={roleCustom}>
          <FormField id="pg-role-custom" label={t("role")} required>
            <SelectField
              id="pg-role-custom"
              options={roleIcons}
              value={roleCustom}
              onValueChange={setRoleCustom}
              searchable={false}
              allowCustom
              labels={{ custom: t("custom.other"), customPlaceholder: t("custom.rolePlaceholder") }}
            />
          </FormField>
        </Demo>

        <Demo title={t("combined.title")} lead={t("combined.lead")} value={teamCustom}>
          <FormField id="pg-team-custom" label={t("teamLabel")} required>
            <SelectField
              id="pg-team-custom"
              options={teams}
              value={teamCustom}
              onValueChange={setTeamCustom}
              allowCustom
              labels={{ placeholder: t("teamPlaceholder"), custom: t("custom.other"), customPlaceholder: t("custom.teamPlaceholder") }}
            />
          </FormField>
        </Demo>
      </div>
    </div>
  );
}
