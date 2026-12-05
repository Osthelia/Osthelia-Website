import { getTranslations } from "next-intl/server";
import { FinanceManager } from "@/components/dashboard/finance-manager";
import { PageTitle } from "@/components/dashboard/page-title";
import { listFinanceEntries } from "@/db/queries";

export default async function DashboardFinancePage() {
  const t = await getTranslations("dashboard.finance");
  const entries = await listFinanceEntries();
  return (
    <>
      <PageTitle title={t("title")} lead={t("lead")} />
      <FinanceManager entries={entries} />
    </>
  );
}
