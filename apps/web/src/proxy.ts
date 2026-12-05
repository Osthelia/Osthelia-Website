// i18n routing middleware (Next.js 16 renamed the "middleware" file convention to "proxy").
// Matches every route except API, internal Next.js assets and files with an extension.
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

export default createMiddleware(routing);

export const config = {
  matcher: ["/((?!api|_next|.*\\..*).*)"],
};
