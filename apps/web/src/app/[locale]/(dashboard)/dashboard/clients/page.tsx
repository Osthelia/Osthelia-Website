import { getTranslations } from "next-intl/server";
import { ClientsManager } from "@/components/dashboard/identity/clients-manager";
import { IdentityAlert } from "@/components/dashboard/identity/identity-alert";
import { PageTitle } from "@/components/dashboard/page-title";
import { requireDashboardAccess } from "@/lib/dashboard/access";
import { identityRequest } from "@/lib/identity/request";
import type { AdminOAuthClient, Group } from "@osthelia/id-contract";

export default async function DashboardClientsPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.identity");
  const [result, groups] = await Promise.all([identityRequest<AdminOAuthClient[]>("/admin/oauth-clients"), identityRequest<Group[]>("/admin/groups")]);
  const failed = !result.ok ? result : !groups.ok ? groups : null;
  return (
    <>
      <PageTitle title={t("nav.clients")} lead={t("clients.lead")} />
      {result.ok && groups.ok ? (
        <ClientsManager clients={result.data} groups={groups.data} />
      ) : (
        <IdentityAlert failure={{ ok: false, reason: "failed", code: failed?.code, message: failed?.message }} />
      )}
    </>
  );
}
