import { createOstheliaServer } from "@osthelia/auth/server";

/** The site's server side of Osthelia ID: session checks and the calls only a site may make. */
export const ostheliaServer = createOstheliaServer({
  internalUrl: process.env.OSTHELIA_ID_INTERNAL_URL ?? "",
  serviceKey: process.env.OSTHELIA_ID_SERVICE_KEY ?? "",
});
