import { getTranslations } from "next-intl/server";
import { PageTitle } from "@/components/dashboard/page-title";
import { SponsorsManager } from "@/components/dashboard/sponsors-manager";
import { listSponsors } from "@/db/queries";

export default async function DashboardSponsorsPage() {
  const t = await getTranslations("dashboard.sponsors");
  const sponsors = await listSponsors();
  return (
    <>
      <PageTitle title={t("title")} lead={t("lead")} />
      <SponsorsManager sponsors={sponsors} />
    </>
  );
}
