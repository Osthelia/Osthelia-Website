"use client";

import { createOstheliaClient } from "@osthelia/auth/client";
import { OstheliaProvider } from "@osthelia/auth/react";
import { type ReactNode, useState } from "react";

/** One client for the whole page. It is created in the browser: requests go to this site's own /o-id. */
export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => createOstheliaClient({ locale: "en" }));
  return <OstheliaProvider client={client}>{children}</OstheliaProvider>;
}
