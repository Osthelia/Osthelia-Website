import { getTranslations } from "next-intl/server";
import { ActivityManager } from "@/components/dashboard/identity/activity-manager";
import { IdentityAlert } from "@/components/dashboard/identity/identity-alert";
import { PageTitle } from "@/components/dashboard/page-title";
import { requireDashboardAccess } from "@/lib/dashboard/access";
import { identityRequest } from "@/lib/identity/request";
import type { AccountActivityPage } from "@osthelia/id-contract";

export default async function DashboardActivityPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.identity");
  const result = await identityRequest<AccountActivityPage>("/admin/activity?limit=50");
  return (
    <>
      <PageTitle title={t("activity.title")} lead={t("activity.lead")} />
      {result.ok ? (
        <ActivityManager first={result.data} />
      ) : (
        <IdentityAlert failure={{ ok: false, reason: "failed", code: result.code, message: result.message }} />
      )}
    </>
  );
}
