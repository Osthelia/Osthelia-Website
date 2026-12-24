import { listTeamMembers } from "@/db/queries";
import { fetchProfiles } from "@/lib/identity/profiles";
import { reportError } from "@/lib/monitoring/report-error";
import { groupTeam, socialLink } from "@/lib/team";

// The members are read at request time, never at build time.
export const dynamic = "force-dynamic";

/** JSON mirror of the team page, in display order, for the other Osthelia sites. */
export async function GET() {
  try {
    const rows = await listTeamMembers();
    const groups = groupTeam(rows, await fetchProfiles(rows.map((row) => row.userId)));
    const members = groups.flatMap(({ members }) =>
      members.map(({ profile, roles, category }) => ({
        id: profile.id,
        name: profile.name,
        picture: profile.picture ?? null,
        bio: profile.bio ?? null,
        category,
        roles,
        socials: profile.socials.map((social) => ({ platform: social.platform.toLowerCase(), ...socialLink(social) })),
      })),
    );
    return Response.json(members, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
  } catch (error) {
    reportError("[api/team] could not load the team", error);
    return Response.json({ error: "Service unavailable" }, { status: 503 });
  }
}
