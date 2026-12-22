import { requireDashboardAccess } from "@/lib/dashboard/access";
import { CircleAlert } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { CdnManager } from "@/components/dashboard/cdn-manager";
import { PageTitle } from "@/components/dashboard/page-title";
import { buildInventory } from "@/lib/cdn/inventory";
import { isCdnConfigured, listObjects } from "@/lib/cdn/storage";
import { reportError } from "@/lib/monitoring/report-error";

export default async function DashboardCdnPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.cdn");
  let problem: "notConfigured" | "unreachable" | null = isCdnConfigured() ? null : "notConfigured";
  let objects: Map<string, string> | null = null;
  if (!problem) {
    try {
      objects = await listObjects();
    } catch (error) {
      reportError("[cdn] listing failed", error);
      problem = "unreachable";
    }
  }

  return (
    <>
      <PageTitle title={t("title")} lead={t("lead")} />
      {objects ? (
        <CdnManager {...buildInventory(objects)} />
      ) : (
        <div role="alert" className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
          {t(problem ?? "unreachable")}
        </div>
      )}
    </>
  );
}
