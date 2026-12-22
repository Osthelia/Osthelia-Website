import { getTranslations } from "next-intl/server";
import { SitesManager } from "@/components/dashboard/identity/sites-manager";
import { IdentityAlert } from "@/components/dashboard/identity/identity-alert";
import { PageTitle } from "@/components/dashboard/page-title";
import { requireDashboardAccess } from "@/lib/dashboard/access";
import { identityRequest } from "@/lib/identity/request";
import type { AdminSite } from "@osthelia/id-contract";

export default async function DashboardSitesPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.identity");
  const result = await identityRequest<AdminSite[]>("/admin/sites");
  return (
    <>
      <PageTitle title={t("nav.sites")} lead={t("sites.lead")} />
      {result.ok ? (
        <SitesManager sites={result.data} />
      ) : (
        <IdentityAlert failure={{ ok: false, reason: "failed", code: result.code, message: result.message }} />
      )}
    </>
  );
}
