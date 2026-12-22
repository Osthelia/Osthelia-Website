// The dashboard is for Osthelia admins signed in with 2FA or a passkey. Osthelia ID decides, on every request.
import { ADMIN_FRESH_AGE_MS } from "@osthelia/id-contract";
import { redirect } from "next/navigation";
import { cache } from "react";
import { identityRequest } from "@/lib/identity/request";

export type DashboardAccess = "allowed" | "signedOut" | "weak" | "notAdmin" | "unavailable";

export const getDashboardAccess = cache(async (): Promise<DashboardAccess> => {
  const result = await identityRequest("/admin/admins");
  if (result.ok) return "allowed";
  if (result.status === 401) return "signedOut";
  if (result.code === "NOT_ADMIN") return "notAdmin";
  if (result.code === "TWO_FACTOR_REQUIRED") return "weak";
  return "unavailable";
});

export const hasDashboardAccess = async () => (await getDashboardAccess()) === "allowed";

/** For changes: like the admin API of Osthelia ID, they also need a recent sign-in. */
export async function getDashboardWriteAccess(): Promise<"allowed" | "stale" | "denied"> {
  if (!(await hasDashboardAccess())) return "denied";
  const result = await identityRequest<{ session?: { createdAt?: string } } | null>("/get-session");
  const signedInAt = Date.parse((result.ok && result.data?.session?.createdAt) || "");
  return Date.now() - signedInAt < ADMIN_FRESH_AGE_MS ? "allowed" : "stale";
}

/** For pages: every page calls it, since a layout does not run again on client navigation. */
export async function requireDashboardAccess() {
  const access = await getDashboardAccess();
  if (access === "signedOut") redirect("/login#dashboard");
  if (access !== "allowed") redirect("/access");
}
