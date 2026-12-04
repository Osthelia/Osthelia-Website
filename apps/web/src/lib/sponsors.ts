import { cache } from "react";
import { listSponsors } from "@/db/queries";

/** Sponsors for the public site, empty when the database cannot be reached. */
export const getSponsors = cache(async () => {
  try {
    return await listSponsors();
  } catch {
    return [];
  }
});
