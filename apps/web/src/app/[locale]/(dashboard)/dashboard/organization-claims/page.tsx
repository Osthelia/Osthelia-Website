import type { OrganizationClaim } from "@osthelia/id-contract";
import { getTranslations } from "next-intl/server";
import { ClaimsManager } from "@/components/dashboard/identity/claims-manager";
import { IdentityAlert } from "@/components/dashboard/identity/identity-alert";
import { PageTitle } from "@/components/dashboard/page-title";
import { requireDashboardAccess } from "@/lib/dashboard/access";
import { identityRequest } from "@/lib/identity/request";

export default async function DashboardClaimsPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.identity");
  const result = await identityRequest<OrganizationClaim[]>("/admin/organization-claims");
  return (
    <>
      <PageTitle title={t("claims.title")} lead={t("claims.lead")} />
      {result.ok ? (
        <ClaimsManager claims={result.data} />
      ) : (
        <IdentityAlert failure={{ ok: false, reason: "failed", code: result.code, message: result.message }} />
      )}
    </>
  );
}
