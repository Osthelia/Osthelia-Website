import type { Profile } from "@osthelia/id-contract";
import { getTranslations } from "next-intl/server";
import { PageTitle } from "@/components/dashboard/page-title";
import { TeamManager } from "@/components/dashboard/team-manager";
import { listTeamMembers } from "@/db/queries";
import { requireDashboardAccess } from "@/lib/dashboard/access";
import { fetchProfiles, isProfileLookupConfigured, lookupError, type LookupError } from "@/lib/identity/profiles";
import { reportError } from "@/lib/monitoring/report-error";
import { sortRoles } from "@/lib/team";

export default async function DashboardTeamPage() {
  await requireDashboardAccess();
  const t = await getTranslations("dashboard.team");
  const rows = await listTeamMembers();
  let profiles: Profile[] | null = null;
  let failure: LookupError | "notConfigured" = "notConfigured";
  const errorText = await getTranslations("dashboard.errors");
  if (isProfileLookupConfigured()) {
    try {
      profiles = await fetchProfiles(rows.map((row) => row.userId));
    } catch (error) {
      reportError("[dashboard] team profiles could not be read", error);
      failure = lookupError(error);
    }
  }
  const byId = new Map(profiles?.map((profile) => [profile.id, profile]));
  return (
    <>
      <PageTitle title={t("title")} lead={t("lead")} />
      {profiles ? (
        <TeamManager
          members={rows.map((row) => {
            const profile = byId.get(row.userId);
            return { userId: row.userId, category: row.category, name: profile?.name ?? null, picture: profile?.picture ?? null, roles: sortRoles(row.roles) };
          })}
        />
      ) : (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {failure === "notConfigured" ? t("notConfigured") : errorText(failure)}
        </p>
      )}
    </>
  );
}
