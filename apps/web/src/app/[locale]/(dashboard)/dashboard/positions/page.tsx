import { requireDashboardAccess } from "@/lib/dashboard/access";
import { getTranslations } from "next-intl/server";
import { PageTitle } from "@/components/dashboard/page-title";
import { PositionsManager } from "@/components/dashboard/positions-manager";
import { listPositions } from "@/db/queries";

export default async function DashboardPositionsPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.positions");
  const positions = await listPositions();
  return (
    <>
      <PageTitle title={t("title")} lead={t("lead")} />
      <PositionsManager positions={positions} />
    </>
  );
}
