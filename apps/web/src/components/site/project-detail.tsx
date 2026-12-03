import { ClipboardList, Code, Eye, Mail, Mic, ShieldCheck, Trophy, Tv, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { ButtonLink } from "@/components/ui/button";
import { PageHead } from "@/components/ui/page-head";
import { SectionHead } from "@/components/ui/section-head";
import type { Project } from "@/lib/projects";
import { cn } from "@/lib/utils";

const OBJECTIVES = [
  { key: "coverage", icon: Eye },
  { key: "reliable", icon: ShieldCheck },
  { key: "open", icon: Code },
  { key: "tools", icon: Tv },
] as const;

const IMPACT = [
  { key: "casters", icon: Mic },
  { key: "prep", icon: ClipboardList },
  { key: "teams", icon: Trophy },
  { key: "fans", icon: Users },
] as const;

/** Detail page of the GC Stats project, texts come from `projects.detail.gcstats`. */
export function ProjectDetail({ project }: { project: Project }) {
  const t = useTranslations("projects");
  const d = useTranslations("projects.detail.gcstats");
  const website = project.links.find((link) => link.key === "website");

  return (
    <section className="section">
      <div className="container">
        <PageHead eyebrow={t(`tags.${project.tagKey}`)} title={project.name} lead={d("lead")} />

        <div className="project-block">
          <SectionHead id="project-about" num="01" eyebrow={d("aboutEyebrow")} title={d("aboutTitle")} />
          <div className="legal-body">
            <p className="muted">{d("aboutBody")}</p>
            <p className="muted">{d("aboutBody2")}</p>
          </div>
        </div>

        <div className="project-block">
          <SectionHead id="project-goal" num="02" eyebrow={d("goalEyebrow")} title={d("goalTitle")} />
          <div className="legal-body">
            <p className="muted">{d("goalBody")}</p>
            <p className="muted">{d("goalBody2")}</p>
            <p className="muted">{d("goalBody3")}</p>
          </div>
        </div>

        <div className="project-block">
          <SectionHead id="project-objectives" num="03" eyebrow={d("objectivesEyebrow")} title={d("objectivesTitle")} />
          <div className="grid-4">
            {OBJECTIVES.map(({ key, icon: Icon }, index) => (
              <article className="card value-card" key={key}>
                <span className={cn("value-icon", index % 2 === 1 && "value-icon--rose")}>
                  <Icon aria-hidden="true" strokeWidth={1.6} />
                </span>
                <h3 className="h3">{d(`objectives.${key}.title`)}</h3>
                <p>{d(`objectives.${key}.body`)}</p>
              </article>
            ))}
          </div>
        </div>

        <div className="project-block">
          <SectionHead id="project-impact" num="04" eyebrow={d("impactEyebrow")} title={d("impactTitle")} lead={d("impactBody")} />
          <div className="grid-4">
            {IMPACT.map(({ key, icon: Icon }, index) => (
              <article className="card value-card" key={key}>
                <span className={cn("value-icon", index % 2 === 1 && "value-icon--rose")}>
                  <Icon aria-hidden="true" strokeWidth={1.6} />
                </span>
                <h3 className="h3">{d(`impact.${key}.title`)}</h3>
                <p>{d(`impact.${key}.body`)}</p>
              </article>
            ))}
          </div>
        </div>

        <div className="partner-band">
          <div className="band-grid" aria-hidden="true" />
          <div>
            <h2 className="h3">{d("ctaTitle")}</h2>
            <p>{d("ctaBody")}</p>
          </div>
          <div className="cta-row">
            {website ? (
              <ButtonLink href={website.href} variant="dark">
                {d("visit")}
              </ButtonLink>
            ) : null}
            {project.email ? (
              <ButtonLink href={`mailto:${project.email}`} variant="secondary">
                <Mail aria-hidden="true" strokeWidth={1.6} />
                {d("write")}
              </ButtonLink>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
