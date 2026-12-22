import { getTranslations } from "next-intl/server";
import { AccountsManager } from "@/components/dashboard/identity/accounts-manager";
import { IdentityAlert } from "@/components/dashboard/identity/identity-alert";
import { PageTitle } from "@/components/dashboard/page-title";
import { requireDashboardAccess } from "@/lib/dashboard/access";
import { identityRequest } from "@/lib/identity/request";
import type { AdminUser } from "@osthelia/id-contract";

export default async function DashboardAccountsPage({ searchParams }: { searchParams: Promise<{ query?: string }> }) {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.identity");
  const query = (await searchParams).query?.trim().slice(0, 320) ?? "";
  const result = await identityRequest<AdminUser[]>(`/admin/users?${new URLSearchParams({ limit: "100", ...(query && { query }) })}`);
  return (
    <>
      <PageTitle title={t("nav.accounts")} lead={t("accounts.lead")} />
      {result.ok ? (
        <AccountsManager key={query} users={result.data} query={query} />
      ) : (
        <IdentityAlert failure={{ ok: false, reason: "failed", code: result.code, message: result.message }} />
      )}
    </>
  );
}
