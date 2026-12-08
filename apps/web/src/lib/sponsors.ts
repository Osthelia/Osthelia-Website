import { cache } from "react";
import { listSponsors } from "@/db/queries";
import { reportError } from "@/lib/monitoring/report-error";

/** Sponsors for the public site, empty when the database cannot be reached. */
export const getSponsors = cache(async () => {
  try {
    return await listSponsors();
  } catch (error) {
    reportError("[sponsors] could not load the sponsors", error);
    return [];
  }
});
