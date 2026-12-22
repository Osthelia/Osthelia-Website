import { listCarbonActions, listCarbonFactors, listCarbonInvoices, listCarbonMilestones, listDailyVisits, listDailyCarbonUsage } from "@/db/carbon";
import { reportError } from "@/lib/monitoring/report-error";
import { invoicedUsage } from "./report";
import { summarize } from "./summary";

/** Null when the database cannot be read. */
export async function loadPublicCarbon() {
  try {
    const [usage, factors, invoices, actions, visits, milestones] = await Promise.all([
      listDailyCarbonUsage(),
      listCarbonFactors(),
      listCarbonInvoices(),
      listCarbonActions(),
      listDailyVisits(),
      listCarbonMilestones(),
    ]);
    const today = new Date().toISOString().slice(0, 10);
    const invoiced = invoicedUsage(invoices, today);
    const offsets = actions.flatMap(({ kind, percent, ...action }) => (kind === "offset" && percent ? [{ ...action, percent }] : []));
    return { ...summarize([...usage, ...invoiced], factors, offsets, today), actions, visits, milestones, today };
  } catch (error) {
    reportError("[ecology] could not load the carbon report", error);
    return null;
  }
}
