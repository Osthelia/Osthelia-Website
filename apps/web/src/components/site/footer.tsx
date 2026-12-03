import { ArrowUpRight, Heart, LayoutDashboard } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { PROJECTS } from "@/lib/projects";
import { isDashboardEnabled } from "@/lib/dashboard/access";
import { KOFI_URL, SOCIALS } from "@/lib/site";
import { ButtonLink } from "@/components/ui/button";
import { Brand } from "./brand";
import { SupportButton } from "./support-dialog";

export function Footer() {
  const t = useTranslations("footer");
  const nav = useTranslations("nav");
  const year = new Date().getFullYear();

  const social = [
    { name: "Discord", href: SOCIALS.discord },
    { name: "X", href: SOCIALS.x },
    { name: "GitHub", href: SOCIALS.github },
    ...(SOCIALS.bluesky ? [{ name: "Bluesky", href: SOCIALS.bluesky }] : []),
    ...(KOFI_URL ? [{ name: "Ko-fi", href: KOFI_URL }] : []),
  ];

  return (
    <footer className="site-footer" aria-labelledby="footer-title">
      <h2 id="footer-title" className="sr-only">
        {t("title")}
      </h2>
      <div className="container footer-grid">
        <div className="footer-brand">
          <Brand />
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
              <Link href="/transparency">{nav("transparency")}</Link>
            </li>
            <li>
              <Link href="/recruitment">{t("recruitment")}</Link>
            </li>
            <li>
              <Link href="/#contact">{t("contact")}</Link>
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
        <nav aria-label={t("social")}>
          <h3 className="footer-h">{t("social")}</h3>
          <ul className="footer-links">
            {social.map((item) => (
              <li key={item.name}>
                <a href={item.href} target="_blank" rel="noopener noreferrer">
                  {item.name}
                  <ArrowUpRight aria-hidden="true" strokeWidth={1.6} />
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="container">
        <div className="footer-bottom">
          <p>{t("copyright", { year })}</p>
          <div className="footer-bottom-end">
            {isDashboardEnabled() ? (
              <ButtonLink href="/dashboard" variant="dark" small>
                <LayoutDashboard aria-hidden="true" strokeWidth={1.6} />
                {t("dashboard")}
              </ButtonLink>
            ) : null}
          </div>
        </div>
      </div>
    </footer>
  );
}
