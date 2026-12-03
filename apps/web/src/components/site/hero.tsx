import { ArrowRight, Heart } from "lucide-react";
import { useTranslations } from "next-intl";
import { ButtonLink } from "@/components/ui/button";
import { SupportButton } from "./support-dialog";

function Orbits() {
  return (
    <svg className="orbits" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <g fill="none" strokeWidth="1">
        <circle cx="800" cy="520" r="260" stroke="#ebe6f1" />
        <circle cx="800" cy="520" r="380" stroke="#e4ddec" />
        <circle cx="800" cy="520" r="500" stroke="#d6b8ff" strokeDasharray="1 9" strokeLinecap="round" strokeWidth="1.5" />
        <circle cx="800" cy="520" r="640" stroke="#ebe6f1" />
        <circle cx="800" cy="520" r="800" stroke="#f1edf6" />
        <circle cx="800" cy="520" r="380" stroke="#9b5cff" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="260 2128" transform="rotate(-75 800 520)" />
        <circle cx="800" cy="520" r="640" stroke="#f9b8e6" strokeWidth="2" strokeLinecap="round" strokeDasharray="300 3722" transform="rotate(170 800 520)" />
      </g>
      <circle cx="1129" cy="330" r="11" fill="#ffffff" stroke="#d6b8ff" />
      <circle cx="1129" cy="330" r="5" fill="#6e35c8" />
      <circle cx="198" cy="301" r="12" fill="#ffffff" stroke="#f9b8e6" />
      <circle cx="198" cy="301" r="5.5" fill="#f17fd8" />
      <circle cx="587" cy="669" r="3.5" fill="#d6b8ff" />
      <circle cx="971" cy="50" r="4" fill="#f17fd8" />
      <circle cx="1573" cy="727" r="4" fill="#9b5cff" />
      <circle cx="1442" cy="460" r="3" fill="#d6b8ff" />
    </svg>
  );
}

export function Hero() {
  const t = useTranslations("hero");
  return (
    <section className="hero" id="top" aria-labelledby="hero-title">
      <div className="hero-texture" aria-hidden="true">
        <div className="dot-field" />
        <Orbits />
        <div className="hero-veil" />
      </div>
      <div className="container hero-inner">
        <h1 id="hero-title" className="h1">
          {t("titleBefore")}
          <span className="accent">{t("titleAccent")}</span>
          {t("titleAfter")}
        </h1>
        <p className="lead">{t("lead")}</p>
        <div className="cta-row">
          <ButtonLink href="/#projets">
            {t("ctaProjects")}
            <ArrowRight aria-hidden="true" strokeWidth={1.6} />
          </ButtonLink>
          <SupportButton variant="secondary">
            <Heart className="heart" aria-hidden="true" strokeWidth={1.6} />
            {t("ctaSupport")}
          </SupportButton>
        </div>
      </div>
    </section>
  );
}
