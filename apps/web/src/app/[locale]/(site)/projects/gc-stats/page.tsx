import { ClipboardList, Code, Eye, Mail, Mic, ShieldCheck, Trophy, Tv, Users } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CardGrid, CtaBand, ProjectSection, ProjectShell, ProjectText } from "@/components/site/project/blocks";
import { projectMetadata } from "@/components/site/project/metadata";
import { ButtonLink } from "@/components/ui/button";
import { getProject } from "@/lib/projects";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return projectMetadata(locale, "gc-stats");
}

export default async function GcStatsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const project = getProject("gc-stats")!;
  const t = await getTranslations("projects");
  const d = await getTranslations("projects.detail.gcstats");
  const website = project.links.find((link) => link.key === "website");

  const objectives = [
    { key: "coverage", icon: Eye },
    { key: "reliable", icon: ShieldCheck },
    { key: "open", icon: Code },
    { key: "tools", icon: Tv },
  ].map((card) => ({ ...card, title: d(`objectives.${card.key}.title`), body: d(`objectives.${card.key}.body`) }));

  const impact = [
    { key: "casters", icon: Mic },
    { key: "prep", icon: ClipboardList },
    { key: "teams", icon: Trophy },
    { key: "fans", icon: Users },
  ].map((card) => ({ ...card, title: d(`impact.${card.key}.title`), body: d(`impact.${card.key}.body`) }));

  return (
    <ProjectShell eyebrow={t("tags.gcstats")} title={project.name} lead={d("lead")}>
      <ProjectSection id="project-about" num="01" eyebrow={d("aboutEyebrow")} title={d("aboutTitle")}>
        <ProjectText paragraphs={[d("aboutBody"), d("aboutBody2")]} />
      </ProjectSection>

      <ProjectSection id="project-goal" num="02" eyebrow={d("goalEyebrow")} title={d("goalTitle")}>
        <ProjectText paragraphs={[d("goalBody"), d("goalBody2"), d("goalBody3")]} />
      </ProjectSection>

      <ProjectSection id="project-objectives" num="03" eyebrow={d("objectivesEyebrow")} title={d("objectivesTitle")}>
        <CardGrid cards={objectives} />
      </ProjectSection>

      <ProjectSection id="project-impact" num="04" eyebrow={d("impactEyebrow")} title={d("impactTitle")} lead={d("impactBody")}>
        <CardGrid cards={impact} />
      </ProjectSection>

      <CtaBand title={d("ctaTitle")} body={d("ctaBody")}>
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
      </CtaBand>
    </ProjectShell>
  );
}
