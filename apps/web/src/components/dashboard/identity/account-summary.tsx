"use client";

import { UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import type { AdminUserDetail } from "@osthelia/id-contract";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Card, CardContent } from "@osthelia/dashboard-ui/components/card";
import { DateTime } from "../date-time";
import { Logo } from "../logo";
import { IdentityAlert } from "./identity-alert";
import { useAccountActions } from "./use-account-actions";

/** Brief information about one account, with the actions on it. */
export function AccountSummary({ user }: { user: AdminUserDetail }) {
  const t = useTranslations("dashboard.identity");
  const router = useRouter();
  const actions = useAccountActions({ onDeleted: () => router.push("/dashboard/accounts") });
  const yesNo = (value: boolean) => (value ? t("account.yes") : t("account.no"));
  const facts: [string, React.ReactNode][] = [
    [
      t("accountId"),
      <code key="id" className="font-mono text-xs">
        {user.id}
      </code>,
    ],
    [t("accounts.joined"), <DateTime key="joined" date={user.created_at} />],
    [t("account.emailVerified"), yesNo(user.email_verified)],
    [t("twoFactor"), yesNo(user.two_factor_enabled)],
    [t("account.passkeys"), user.passkey_count],
    [t("account.password"), yesNo(user.has_password)],
    [t("account.sessions"), user.active_session_count],
    [t("account.pronouns"), user.pronouns || "-"],
    [t("account.bio"), user.bio || "-"],
  ];

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Logo name={user.name} src={user.picture} icon={UserRound} className="size-14" />
          <div className="flex min-w-0 flex-col">
            <span className="text-lg font-semibold">{user.name}</span>
            <span className="text-sm text-muted-foreground">{[user.username, user.email].filter(Boolean).join(" · ")}</span>
          </div>
        </div>
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {facts.map(([label, value]) => (
            <div key={label} className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-sm break-words">{value}</dd>
            </div>
          ))}
        </dl>
        <IdentityAlert failure={actions.failure} />
        <div className="flex flex-wrap gap-2">
          {actions.items(user).map(({ label, Icon, onClick }) => (
            <Button key={label} type="button" variant="outline" size="sm" disabled={actions.pending} onClick={onClick}>
              <Icon aria-hidden="true" />
              {label}
            </Button>
          ))}
        </div>
      </CardContent>
      {actions.dialogs}
    </Card>
  );
}
