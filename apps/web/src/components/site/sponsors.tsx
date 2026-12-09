import { ArrowRight, Heart } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { ButtonLink } from "@/components/ui/button";
import { SectionHead } from "@/components/ui/section-head";
import { getSponsors } from "@/lib/sponsors";
import { Markdown } from "./markdown";
import { SponsorLogo } from "./sponsor-logo";
import { SupportButton } from "./support-dialog";

export async function Sponsors({ num }: { num: string }) {
  const [t, sponsors] = await Promise.all([getTranslations("sponsors"), getSponsors()]);
  return (
    <section className="section section--soft" id="sponsors" aria-labelledby="sponsors-title">
      <div className="container">
        <SectionHead id="sponsors-title" num={num} eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />
        {sponsors.length === 0 ? <p className="lead">{t("empty")}</p> : null}
        <div className="grid-3">
          {sponsors.map((sponsor) => (
            <article className="card sponsor-card" key={sponsor.name}>
              <SponsorLogo name={sponsor.name} src={sponsor.logo} alt={t("logoAlt", { name: sponsor.name })} />
              <div className="meta">
                <h3 className="h3">{sponsor.name}</h3>
                <span className="tag">{t("tier")}</span>
              </div>
              {sponsor.description ? <Markdown className="desc">{sponsor.description}</Markdown> : null}
              <a className="text-link" href={sponsor.href} target="_blank" rel="noopener noreferrer">
                {t("visit", { name: sponsor.name })}
                <ArrowRight aria-hidden="true" strokeWidth={1.6} />
              </a>
            </article>
          ))}
        </div>
        <div className="partner-band">
          <div className="band-grid" aria-hidden="true" />
          <div>
            <h3 className="h3">{t("bandTitle")}</h3>
            <p>{t("bandBody")}</p>
          </div>
          <div className="cta-row">
            <ButtonLink href="/#contact" variant="dark">
              {t("becomePartner")}
            </ButtonLink>
            <SupportButton>
              <Heart aria-hidden="true" strokeWidth={1.6} />
              {t("support")}
            </SupportButton>
          </div>
        </div>
      </div>
    </section>
  );
}
