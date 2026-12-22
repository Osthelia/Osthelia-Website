import { requireDashboardAccess } from "@/lib/dashboard/access";
import { getTranslations } from "next-intl/server";
import { NewsManager } from "@/components/dashboard/news-manager";
import { PageTitle } from "@/components/dashboard/page-title";
import { listNews } from "@/db/queries";

export default async function DashboardNewsPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.news");
  const news = await listNews();
  return (
    <>
      <PageTitle title={t("title")} lead={t("lead")} />
      <NewsManager news={news} />
    </>
  );
}
