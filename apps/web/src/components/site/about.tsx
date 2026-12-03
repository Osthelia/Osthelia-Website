import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { Eyebrow } from "@/components/ui/section-head";
import { Link } from "@/i18n/navigation";
import { PROJECTS } from "@/lib/projects";
import { MEMBERS_COUNT } from "@/lib/site";
import { SPONSORS } from "@/lib/sponsors";

export function About() {
  const t = useTranslations("about");
  const stats = [
    { label: t("stats.projects"), value: String(PROJECTS.length).padStart(2, "0") },
    { label: t("stats.second"), value: String(SPONSORS.length).padStart(2, "0") },
    { label: t("stats.third"), value: String(MEMBERS_COUNT).padStart(2, "0") },
    { label: "TBD", value: "00" },
  ];

  return (
    <section className="section" id="association" aria-labelledby="about-title">
      <div className="container">
        <div className="about-grid">
          <div>
            <Eyebrow num="01">{t("eyebrow")}</Eyebrow>
            <h2 id="about-title" className="h2">
              {t("title")}
            </h2>
          </div>
          <div className="about-body">
            <p className="lead">{t("lead")}</p>
            <p>{t("p1")}</p>
            <p>{t("p2")}</p>
            <p>{t("p3")}</p>
            <p>{t("p4")}</p>
            <Link className="text-link" href="/team">
              {t("teamLink")}
              <ArrowRight aria-hidden="true" strokeWidth={1.6} />
            </Link>
          </div>
        </div>
        <dl className="stats">
          {stats.map((stat) => (
            <div className="stat" key={stat.label}>
              <dt>{stat.label}</dt>
              <dd>{stat.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
