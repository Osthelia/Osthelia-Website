import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { AccountConnections } from "@/components/dashboard/identity/account-connections";
import { AccountRoles } from "@/components/dashboard/identity/account-roles";
import { AccountSummary } from "@/components/dashboard/identity/account-summary";
import { ActivityManager } from "@/components/dashboard/identity/activity-manager";
import { IdentityAlert } from "@/components/dashboard/identity/identity-alert";
import { PageTitle } from "@/components/dashboard/page-title";
import { Link } from "@/i18n/navigation";
import { requireDashboardAccess } from "@/lib/dashboard/access";
import { identityRequest } from "@/lib/identity/request";
import type { AccountActivityPage, AdminUserDetail, Group } from "@osthelia/id-contract";

export default async function DashboardAccountPage({ params }: { params: Promise<{ id: string }> }) {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.identity");
  const userId = new URLSearchParams({ user_id: decodeURIComponent((await params).id) });
  const [account, groups, activity] = await Promise.all([
    identityRequest<AdminUserDetail>(`/admin/users/detail?${userId}`),
    identityRequest<Group[]>("/admin/groups"),
    identityRequest<AccountActivityPage>(`/admin/activity?${userId}&limit=50`),
  ]);
  const back = (
    <Link
      href="/dashboard/accounts"
      className="flex w-fit items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:underline active:opacity-60"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      {t("account.back")}
    </Link>
  );
  const failed = !account.ok ? account : !groups.ok ? groups : null;
  if (!account.ok || !groups.ok) {
    return (
      <>
        {back}
        <IdentityAlert failure={{ ok: false, reason: "failed", code: failed?.code, message: failed?.message }} />
      </>
    );
  }
  return (
    <>
      {back}
      <PageTitle title={account.data.name} lead={t("account.lead")} />
      <AccountSummary user={account.data} />
      <AccountRoles user={account.data} groups={groups.data} />
      <AccountConnections user={account.data} />
      <h2 className="text-lg font-semibold">{t("account.logs")}</h2>
      {activity.ok ? (
        // Keyed on the latest entry, so that an action made on this page shows up.
        <ActivityManager key={activity.data.entries[0]?.id} first={activity.data} userId={account.data.id} />
      ) : (
        <IdentityAlert failure={{ ok: false, reason: "failed", code: activity.code, message: activity.message }} />
      )}
    </>
  );
}
