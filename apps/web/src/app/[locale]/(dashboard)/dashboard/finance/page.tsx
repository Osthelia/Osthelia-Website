import { requireDashboardAccess } from "@/lib/dashboard/access";
import { Contact } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { FinanceManager } from "@/components/dashboard/finance-manager";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Link } from "@/i18n/navigation";
import { PageTitle } from "@/components/dashboard/page-title";
import { listFinanceEntries, listParties } from "@/db/queries";

export default async function DashboardFinancePage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.finance");
  const [entries, parties] = await Promise.all([listFinanceEntries(), listParties()]);
  return (
    <>
      <PageTitle
        title={t("title")}
        lead={t("lead")}
        action={
          <Button asChild variant="outline">
            <Link href="/dashboard/parties">
              <Contact aria-hidden="true" />
              {t("manageParties")}
            </Link>
          </Button>
        }
      />
      <FinanceManager entries={entries} parties={parties} />
    </>
  );
}
