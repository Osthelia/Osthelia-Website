import { createNavigation } from "next-intl/navigation";
import { routing } from "./routing";

// Locale-aware Link/router/pathname helpers: use these instead of next/link and next/navigation
// anywhere a link should stay in the current locale.
export const { Link, redirect, usePathname, useRouter, getPathname } = createNavigation(routing);
