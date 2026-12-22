import { requireDashboardAccess } from "@/lib/dashboard/access";
import { getTranslations } from "next-intl/server";
import { PageTitle } from "@/components/dashboard/page-title";
import { PartiesManager } from "@/components/dashboard/parties-manager";
import { listParties } from "@/db/queries";

export default async function DashboardPartiesPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.parties");
  const parties = await listParties();
  return (
    <>
      <PageTitle title={t("title")} lead={t("lead")} />
      <PartiesManager parties={parties} />
    </>
  );
}
