import { ArrowRight, ArrowUpRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { ProjectPreview } from "@/components/site/project-preview";
import { SectionHead } from "@/components/ui/section-head";
import { Link } from "@/i18n/navigation";
import { LOREM_IPSUM } from "@/lib/placeholder";
import { PROJECTS } from "@/lib/projects";

export function Projects() {
  const t = useTranslations("projects");
  return (
    <section className="section" id="projets" aria-labelledby="projects-title">
      <div className="container">
        <SectionHead id="projects-title" num="03" eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />
        {PROJECTS.length === 0 ? <p className="lead">{LOREM_IPSUM}</p> : null}
        <div className="grid-3">
          {PROJECTS.map((project) => (
            <article className="card card--hover project-card" key={project.slug}>
              <div className="project-preview">
                <span className="tag">{t(`tags.${project.tagKey}`)}</span>
                {project.links.some((link) => link.key === "website") ? (
                  <ProjectPreview slug={project.slug} initials={project.initials} alt={t("previewAlt", { name: project.name })} />
                ) : (
                  <span className="logo-tile logo-tile--lg" role="img" aria-label={t("logoAlt", { name: project.name })}>
                    {project.initials}
                  </span>
                )}
              </div>
              <div className="project-body">
                <h3 className="h3">{project.name}</h3>
                <p className="desc">{t(`descriptions.${project.tagKey}`)}</p>
                {project.links.length > 0 ? (
                  <ul className="chips" aria-label={t("linksLabel", { name: project.name })}>
                    {project.links.map((link) => (
                      <li key={link.key}>
                        <a className="chip" href={link.href} target="_blank" rel="noopener noreferrer">
                          {t(`links.${link.key}`)}
                          <ArrowUpRight aria-hidden="true" strokeWidth={1.6} />
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <Link className="card-link" href={`/projects/${project.slug}`}>
                  {t("discover", { name: project.name })}
                  <ArrowRight aria-hidden="true" strokeWidth={1.6} />
                </Link>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
