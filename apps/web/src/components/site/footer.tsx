import { Heart } from "lucide-react";
import { useTranslations } from "next-intl";
import { siBluesky, siDiscord, siGithub, siX } from "simple-icons";
import { Link } from "@/i18n/navigation";
import { PROJECTS } from "@/lib/projects";
import { SOCIALS } from "@/lib/site";
import { Brand } from "./brand";
import { SupportButton } from "./support-dialog";

export function Footer() {
  const t = useTranslations("footer");
  const nav = useTranslations("nav");
  const year = new Date().getFullYear();

  const social = [
    { name: "Discord", href: SOCIALS.discord, icon: siDiscord },
    { name: "X", href: SOCIALS.x, icon: siX },
    { name: "GitHub", href: SOCIALS.github, icon: siGithub },
    ...(SOCIALS.bluesky ? [{ name: "Bluesky", href: SOCIALS.bluesky, icon: siBluesky }] : []),
  ];

  return (
    <footer className="site-footer" aria-labelledby="footer-title">
      <h2 id="footer-title" className="sr-only">
        {t("title")}
      </h2>
      <div className="container footer-grid">
        <div className="footer-brand">
          <Brand variant="white" />
          <p>{t("tagline")}</p>
          <SupportButton variant="dark" small>
            <Heart className="heart" aria-hidden="true" strokeWidth={1.6} />
            {t("support")}
          </SupportButton>
        </div>
        <nav aria-label={t("association")}>
          <h3 className="footer-h">{t("association")}</h3>
          <ul className="footer-links">
            <li>
              <Link href="/team">{nav("team")}</Link>
            </li>
            <li>
              <Link href="/recruitment">{t("recruitment")}</Link>
            </li>
            <li>
              <Link href="/#contact">{t("contact")}</Link>
            </li>
          </ul>
        </nav>
        <nav aria-label={nav("transparency")}>
          <h3 className="footer-h">{nav("transparency")}</h3>
          <ul className="footer-links">
            <li>
              <Link href="/transparency">{nav("transparency")}</Link>
            </li>
            <li>
              <Link href="/finance">{t("finance")}</Link>
            </li>
            <li>
              <Link href="/ecology">{t("ecology")}</Link>
            </li>
          </ul>
        </nav>
        <nav aria-label={t("projects")}>
          <h3 className="footer-h">{t("projects")}</h3>
          <ul className="footer-links">
            {PROJECTS.map((project) => (
              <li key={project.slug}>
                <Link href={`/projects/${project.slug}`}>{project.name}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label={t("information")}>
          <h3 className="footer-h">{t("information")}</h3>
          <ul className="footer-links">
            <li>
              <Link href="/legal">{t("legal")}</Link>
            </li>
            <li>
              <Link href="/ai-usage">{t("aiUsage")}</Link>
            </li>
            <li>
              <Link href="/privacy">{t("privacy")}</Link>
            </li>
          </ul>
        </nav>
      </div>
      <div className="container">
        <div className="footer-bottom">
          <p>{t("copyright", { year })}</p>
          <div className="footer-bottom-end">
            <nav aria-label={t("social")}>
              <ul className="footer-social">
                {social.map((item) => (
                  <li key={item.name}>
                    <a href={item.href} target="_blank" rel="noopener noreferrer" aria-label={item.name} title={item.name}>
                      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d={item.icon.path} />
                      </svg>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </div>
      </div>
    </footer>
  );
}
