import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { routing } from "@/i18n/routing";
import { listTeamMembers } from "@/db/queries";
import { fetchProfiles } from "@/lib/identity/profiles";
import { reportError } from "@/lib/monitoring/report-error";
import { groupTeam, pronounGender, socialLink } from "@/lib/team";

// The members are read at request time, never at build time.
export const dynamic = "force-dynamic";

/**
 * JSON mirror of the team page, in display order, for the other Osthelia sites.
 * `roleLabels` follows the pronouns of the member, in the language of `?locale=` (English by default).
 */
export async function GET(request: Request) {
  const requested = new URL(request.url).searchParams.get("locale");
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  try {
    const t = await getTranslations({ locale, namespace: "team.roles" });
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
        roleLabels: roles.map((role) => t(role, { gender: pronounGender(profile.pronouns) })),
        socials: profile.socials.map((social) => ({ platform: social.platform.toLowerCase(), ...socialLink(social) })),
      })),
    );
    return Response.json(members, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
  } catch (error) {
    reportError("[api/team] could not load the team", error);
    return Response.json({ error: "Service unavailable" }, { status: 503 });
  }
}
