import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Avatar } from "@/components/site/avatar";
import { PageHead } from "@/components/ui/page-head";
import { ButtonLink } from "@/components/ui/button";
import { type AppLocale } from "@/i18n/routing";
import { SOCIALS } from "@/lib/site";
import { listTeamMembers } from "@/db/queries";
import { fetchProfiles } from "@/lib/identity/profiles";
import { reportError } from "@/lib/monitoring/report-error";
import { groupTeam, pronounGender, socialLink } from "@/lib/team";

type Props = { params: Promise<{ locale: string }> };

export const dynamic = "force-dynamic";

/** Null when the database or Osthelia ID cannot answer. */
async function loadTeam() {
  try {
    const rows = await listTeamMembers();
    return groupTeam(rows, await fetchProfiles(rows.map((row) => row.userId)));
  } catch (error) {
    reportError("[team] could not load the team", error);
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as AppLocale, namespace: "team" });
  return { title: t("title"), description: t("lead") };
}

export default async function TeamPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("team");
  const groups = await loadTeam();

  return (
    <section className="section">
      <div className="container">
        <PageHead eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />

        {groups === null ? <p className="lead">{t("unavailable")}</p> : null}
        {groups?.length === 0 ? <p className="lead">{t("empty")}</p> : null}
        {groups?.map(({ category, members }) => (
          <div className="team-group" key={category} role="group" aria-labelledby={`team-${category}`}>
            <h2 id={`team-${category}`} className="team-group-title">
              {t(`categories.${category}`)}
            </h2>
            <div className="grid-3">
              {members.map(({ profile, roles }) => (
                <article className="card team-card" key={profile.id}>
                  <div className="team-card-head">
                    <Avatar name={profile.name} src={profile.picture} />
                    <div>
                      <h3 className="h3">{profile.name}</h3>
                      <div className="team-roles">
                        {roles.map((role) => (
                          <span className="tag tag--accent" key={role}>
                            {t(`roles.${role}`, { gender: pronounGender(profile.pronouns) })}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  {profile.bio ? <p className="team-bio">{profile.bio}</p> : null}
                  {profile.socials.length > 0 ? (
                    <ul className="chips" aria-label={t("socialsOf", { name: profile.name })}>
                      {profile.socials.map(socialLink).map(({ label, href, handle }, index) => (
                        <li key={index}>
                          {href ? (
                            <a className="chip" href={href} target="_blank" rel="noopener noreferrer">
                              {label}
                            </a>
                          ) : (
                            <span className="chip">{t("socialHandle", { label, handle })}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </article>
              ))}
            </div>
          </div>
        ))}

        <div className="partner-band">
          <div className="band-grid" aria-hidden="true" />
          <div>
            <h2 className="h3">{t("joinTitle")}</h2>
            <p>{t("joinBody")}</p>
          </div>
          <div className="cta-row">
            <ButtonLink href="/recruitment" variant="dark">
              {t("joinCta")}
            </ButtonLink>
            <ButtonLink href={SOCIALS.discord} variant="secondary">
              Discord
            </ButtonLink>
          </div>
        </div>
      </div>
    </section>
  );
}
