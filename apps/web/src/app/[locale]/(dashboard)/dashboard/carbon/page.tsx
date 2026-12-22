import { requireDashboardAccess } from "@/lib/dashboard/access";
import { getTranslations } from "next-intl/server";
import { CarbonManager } from "@/components/dashboard/carbon-manager";
import { PageTitle } from "@/components/dashboard/page-title";
import { listCarbonActions, listCarbonCollectors, listCarbonFactors, listCarbonInvoices, listCarbonMilestones, listDailyCarbonUsage } from "@/db/carbon";
import { COLLECTORS } from "@/lib/carbon/collect";
import { buildReport, invoicedUsage } from "@/lib/carbon/report";

export default async function DashboardCarbonPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.carbon");
  const [actions, usage, factors, states, invoices, milestones] = await Promise.all([
    listCarbonActions(),
    listDailyCarbonUsage(),
    listCarbonFactors(),
    listCarbonCollectors(),
    listCarbonInvoices(),
    listCarbonMilestones(),
  ]);
  const collectors = COLLECTORS.map(({ name, isConfigured }) => {
    const state = states.find((s) => s.name === name);
    return {
      name,
      configured: isConfigured(),
      coveredUntil: state?.coveredUntil ?? null,
      lastRunAt: state?.lastRunAt ?? null,
      error: state?.error ?? null,
    };
  });
  return (
    <>
      <PageTitle title={t("title")} lead={t("lead")} />
      <CarbonManager
        {...buildReport([...usage, ...invoicedUsage(invoices, new Date().toISOString().slice(0, 10))], factors)}
        actions={actions}
        milestones={milestones}
        invoices={invoices}
        factors={factors}
        collectors={collectors}
      />
    </>
  );
}
