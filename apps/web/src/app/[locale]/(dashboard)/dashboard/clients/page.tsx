import { getTranslations } from "next-intl/server";
import { ClientsManager } from "@/components/dashboard/identity/clients-manager";
import { IdentityAlert } from "@/components/dashboard/identity/identity-alert";
import { PageTitle } from "@/components/dashboard/page-title";
import { requireDashboardAccess } from "@/lib/dashboard/access";
import { identityRequest } from "@/lib/identity/request";
import type { AdminOAuthClient } from "@osthelia/id-contract";

export default async function DashboardClientsPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.identity");
  const result = await identityRequest<AdminOAuthClient[]>("/admin/oauth-clients");
  return (
    <>
      <PageTitle title={t("nav.clients")} lead={t("clients.lead")} />
      {result.ok ? (
        <ClientsManager clients={result.data} />
      ) : (
        <IdentityAlert failure={{ ok: false, reason: "failed", code: result.code, message: result.message }} />
      )}
    </>
  );
}
