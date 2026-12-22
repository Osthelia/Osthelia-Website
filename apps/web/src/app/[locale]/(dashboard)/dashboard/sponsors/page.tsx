import { requireDashboardAccess } from "@/lib/dashboard/access";
import { getTranslations } from "next-intl/server";
import { PageTitle } from "@/components/dashboard/page-title";
import { SponsorsManager } from "@/components/dashboard/sponsors-manager";
import { listSponsors } from "@/db/queries";

export default async function DashboardSponsorsPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.sponsors");
  const sponsors = await listSponsors();
  return (
    <>
      <PageTitle title={t("title")} lead={t("lead")} />
      <SponsorsManager sponsors={sponsors} />
    </>
  );
}
