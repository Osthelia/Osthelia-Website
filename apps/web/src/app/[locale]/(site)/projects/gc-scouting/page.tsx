import { BadgeCheck, Bell, Heart, ListOrdered, Megaphone, SlidersHorizontal, Sparkles, Users } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CardGrid, CtaBand, ProjectSection, ProjectShell, ProjectText, ReworkNotice } from "@/components/site/project/blocks";
import { projectMetadata } from "@/components/site/project/metadata";
import { ButtonLink } from "@/components/ui/button";
import { getProject } from "@/lib/projects";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return projectMetadata(locale, "gc-scouting");
}

export default async function GcScoutingPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const project = getProject("gc-scouting")!;
  const t = await getTranslations("projects");
  const d = await getTranslations("projects.detail.gcscouting");
  const website = project.links.find((link) => link.key === "website");

  const objectives = [
    { key: "simple", icon: Sparkles },
    { key: "reliable", icon: BadgeCheck },
    { key: "free", icon: Heart },
    { key: "community", icon: Users },
  ].map((card) => ({ ...card, title: d(`objectives.${card.key}.title`), body: d(`objectives.${card.key}.body`) }));

  const features = [
    { key: "types", icon: Megaphone },
    { key: "filters", icon: SlidersHorizontal },
    { key: "tierlist", icon: ListOrdered },
    { key: "bot", icon: Bell },
  ].map((card) => ({ ...card, title: d(`features.${card.key}.title`), body: d(`features.${card.key}.body`) }));

  return (
    <ProjectShell eyebrow={t("tags.gcscouting")} title={project.name} lead={d("lead")}>
      <ProjectSection id="project-about" num="01" eyebrow={d("aboutEyebrow")} title={d("aboutTitle")}>
        <ProjectText paragraphs={[d("aboutBody"), d("aboutBody2")]} />
      </ProjectSection>

      <ProjectSection id="project-goal" num="02" eyebrow={d("goalEyebrow")} title={d("goalTitle")}>
        <ProjectText paragraphs={[d("goalBody"), d("goalBody2"), d("goalBody3")]} />
      </ProjectSection>

      <ProjectSection id="project-objectives" num="03" eyebrow={d("objectivesEyebrow")} title={d("objectivesTitle")}>
        <CardGrid cards={objectives} />
      </ProjectSection>

      <ProjectSection id="project-features" num="04" eyebrow={d("featuresEyebrow")} title={d("featuresTitle")} lead={d("featuresBody")}>
        <CardGrid cards={features} />
      </ProjectSection>

      <CtaBand title={d("ctaTitle")} body={d("ctaBody")}>
        {website ? (
          <ButtonLink href={website.href} variant="dark">
            {d("visit")}
          </ButtonLink>
        ) : null}
      </CtaBand>

      {project.rework ? <ReworkNotice title={d("reworkTitle")} body={d("reworkBody")} /> : null}
    </ProjectShell>
  );
}
