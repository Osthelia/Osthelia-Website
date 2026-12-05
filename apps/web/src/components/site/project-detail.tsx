import {
  BadgeCheck,
  Bell,
  ClipboardList,
  Code,
  Eye,
  Heart,
  ListOrdered,
  Mail,
  Megaphone,
  Mic,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trophy,
  TriangleAlert,
  Tv,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { ButtonLink } from "@/components/ui/button";
import { PageHead } from "@/components/ui/page-head";
import { SectionHead } from "@/components/ui/section-head";
import type { Project } from "@/lib/projects";
import { cn } from "@/lib/utils";

type Card = { key: string; icon: LucideIcon };

type Layout = {
  objectives: Card[];
  /** Second card grid: its message prefix (`impact` or `features`) and cards. */
  extra: { prefix: "impact" | "features"; cards: Card[] };
};

const LAYOUTS: Record<Project["tagKey"], Layout> = {
  gcstats: {
    objectives: [
      { key: "coverage", icon: Eye },
      { key: "reliable", icon: ShieldCheck },
      { key: "open", icon: Code },
      { key: "tools", icon: Tv },
    ],
    extra: {
      prefix: "impact",
      cards: [
        { key: "casters", icon: Mic },
        { key: "prep", icon: ClipboardList },
        { key: "teams", icon: Trophy },
        { key: "fans", icon: Users },
      ],
    },
  },
  gcscouting: {
    objectives: [
      { key: "simple", icon: Sparkles },
      { key: "reliable", icon: BadgeCheck },
      { key: "free", icon: Heart },
      { key: "community", icon: Users },
    ],
    extra: {
      prefix: "features",
      cards: [
        { key: "types", icon: Megaphone },
        { key: "filters", icon: SlidersHorizontal },
        { key: "tierlist", icon: ListOrdered },
        { key: "bot", icon: Bell },
      ],
    },
  },
};

function CardGrid({ cards, d, prefix }: { cards: Card[]; d: (key: string) => string; prefix: string }) {
  return (
    <div className="grid-4">
      {cards.map(({ key, icon: Icon }, index) => (
        <article className="card value-card" key={key}>
          <span className={cn("value-icon", index % 2 === 1 && "value-icon--rose")}>
            <Icon aria-hidden="true" strokeWidth={1.6} />
          </span>
          <h3 className="h3">{d(`${prefix}.${key}.title`)}</h3>
          <p>{d(`${prefix}.${key}.body`)}</p>
        </article>
      ))}
    </div>
  );
}

/** Detail page of a project, texts come from `projects.detail.<tagKey>`. */
export function ProjectDetail({ project }: { project: Project }) {
  const t = useTranslations("projects");
  const d = useTranslations(`projects.detail.${project.tagKey}`);
  const layout = LAYOUTS[project.tagKey];
  const website = project.links.find((link) => link.key === "website");
  const discord = project.links.find((link) => link.key === "discord");
  const extraPrefix = layout.extra.prefix;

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
          <CardGrid cards={layout.objectives} d={d} prefix="objectives" />
        </div>

        <div className="project-block">
          <SectionHead id="project-extra" num="04" eyebrow={d(`${extraPrefix}Eyebrow`)} title={d(`${extraPrefix}Title`)} lead={d(`${extraPrefix}Body`)} />
          <CardGrid cards={layout.extra.cards} d={d} prefix={extraPrefix} />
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
            ) : discord ? (
              <ButtonLink href={discord.href} variant="dark">
                {d("join")}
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

        {project.rework ? (
          <div className="project-warning" role="note">
            <TriangleAlert aria-hidden="true" strokeWidth={1.6} />
            <div>
              <h2 className="h3">{d("reworkTitle")}</h2>
              <p>{d("reworkBody")}</p>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
