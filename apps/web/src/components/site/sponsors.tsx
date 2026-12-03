import { ArrowRight, Heart } from "lucide-react";
import { useTranslations } from "next-intl";
import { ButtonLink } from "@/components/ui/button";
import { SectionHead } from "@/components/ui/section-head";
import { LOREM_IPSUM } from "@/lib/placeholder";
import { SPONSORS } from "@/lib/sponsors";
import { SupportButton } from "./support-dialog";

export function Sponsors() {
  const t = useTranslations("sponsors");
  return (
    <section className="section section--soft" id="sponsors" aria-labelledby="sponsors-title">
      <div className="container">
        <SectionHead id="sponsors-title" num="04" eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />
        {SPONSORS.length === 0 ? <p className="lead">{LOREM_IPSUM}</p> : null}
        <div className="grid-3">
          {SPONSORS.map((sponsor) => (
            <article className="card sponsor-card" key={sponsor.name}>
              <div className="sponsor-logo" role="img" aria-label={t("logoAlt", { name: sponsor.name })}>
                {sponsor.name}
              </div>
              <div className="meta">
                <h3 className="h3">{sponsor.name}</h3>
                <span className="tag">{t("tier")}</span>
              </div>
              <p className="desc">{t(`items.${sponsor.slug}`)}</p>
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
