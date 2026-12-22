import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Avatar } from "@/components/site/avatar";
import { PageHead } from "@/components/ui/page-head";
import { ButtonLink } from "@/components/ui/button";
import { type AppLocale } from "@/i18n/routing";
import { SOCIALS } from "@/lib/site";
import { getTeamByCategory, type SocialKey } from "@/lib/team";

type Props = { params: Promise<{ locale: string }> };

const SOCIAL_LABELS: Record<SocialKey, string> = {
  twitch: "Twitch",
  twitter: "X",
  discord: "Discord",
  tiktok: "TikTok",
  youtube: "YouTube",
  instagram: "Instagram",
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as AppLocale, namespace: "team" });
  return { title: t("title"), description: t("lead") };
}

export default async function TeamPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("team");
  const groups = getTeamByCategory();

  return (
    <section className="section">
      <div className="container">
        <PageHead eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />

        {groups.map(({ category, members }) => (
          <div className="team-group" key={category} role="group" aria-labelledby={`team-${category}`}>
            <h2 id={`team-${category}`} className="team-group-title">
              {t(`categories.${category}`)}
            </h2>
            <div className="grid-3">
              {members.map((member) => {
                const bio = t.has(`bios.${member.id}`) ? t(`bios.${member.id}`) : null;
                const socials = Object.entries(member.socials) as [SocialKey, string][];
                return (
                  <article className="card team-card" key={member.id}>
                    <div className="team-card-head">
                      <Avatar name={member.name} src={member.image} />
                      <div>
                        <h3 className="h3">{member.name}</h3>
                        <span className="tag tag--accent">{t(`roles.${member.role}`)}</span>
                      </div>
                    </div>
                    {bio ? <p className="team-bio">{bio}</p> : null}
                    {socials.length > 0 ? (
                      <ul className="chips" aria-label={t("socialsOf", { name: member.name })}>
                        {socials.map(([key, href]) => (
                          <li key={key}>
                            <a className="chip" href={href} target="_blank" rel="noopener noreferrer">
                              {SOCIAL_LABELS[key]}
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </article>
                );
              })}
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
