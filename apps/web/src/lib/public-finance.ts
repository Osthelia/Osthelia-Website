import { listPublicFinanceEntries } from "@/db/queries";
import { reportError } from "@/lib/monitoring/report-error";

/** Null when the database cannot be read. */
export async function loadPublicFinanceEntries() {
  try {
    return await listPublicFinanceEntries();
  } catch (error) {
    reportError("[finance] could not load the finance entries", error);
    return null;
  }
}
