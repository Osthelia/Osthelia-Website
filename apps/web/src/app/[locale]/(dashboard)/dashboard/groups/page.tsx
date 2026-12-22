import { getTranslations } from "next-intl/server";
import { GroupsManager } from "@/components/dashboard/identity/groups-manager";
import { IdentityAlert } from "@/components/dashboard/identity/identity-alert";
import { PageTitle } from "@/components/dashboard/page-title";
import { requireDashboardAccess } from "@/lib/dashboard/access";
import { identityRequest } from "@/lib/identity/request";
import type { Group } from "@osthelia/id-contract";

export default async function DashboardGroupsPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.identity");
  const result = await identityRequest<Group[]>("/admin/groups");
  return (
    <>
      <PageTitle title={t("groups.title")} lead={t("groups.lead")} />
      {result.ok ? (
        <GroupsManager groups={result.data} />
      ) : (
        <IdentityAlert failure={{ ok: false, reason: "failed", code: result.code, message: result.message }} />
      )}
    </>
  );
}
