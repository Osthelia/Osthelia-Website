import { getTranslations } from "next-intl/server";
import { AdminsManager } from "@/components/dashboard/identity/admins-manager";
import { IdentityAlert } from "@/components/dashboard/identity/identity-alert";
import { PageTitle } from "@/components/dashboard/page-title";
import { requireDashboardAccess } from "@/lib/dashboard/access";
import { identityRequest } from "@/lib/identity/request";
import type { OstheliaAdmin } from "@osthelia/id-contract";

export default async function DashboardAdminsPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.identity");
  const result = await identityRequest<OstheliaAdmin[]>("/admin/admins");
  return (
    <>
      <PageTitle title={t("admins.title")} lead={t("admins.lead")} />
      {result.ok ? (
        <AdminsManager admins={result.data} />
      ) : (
        <IdentityAlert failure={{ ok: false, reason: "failed", code: result.code, message: result.message }} />
      )}
    </>
  );
}
