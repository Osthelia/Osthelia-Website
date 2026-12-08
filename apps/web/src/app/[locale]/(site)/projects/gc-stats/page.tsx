import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CalendarDays,
  ClipboardList,
  Copy,
  History,
  LayoutDashboard,
  Mail,
  Mic,
  Network,
  Newspaper,
  Repeat,
  Server,
  ShieldCheck,
  MessagesSquare,
  Trophy,
  Users,
} from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ProjectPreview } from "@/components/site/project-preview";
import { CardGrid, CtaBand, ProjectSection, ProjectShell, ProjectText } from "@/components/site/project/blocks";
import { projectMetadata } from "@/components/site/project/metadata";
import { CompareTable, FactStrip, FeatureList, ProjectToc, StatusCards, Timeline, ToolSpotlight } from "@/components/site/project/story";
import { ButtonLink } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { getProject } from "@/lib/projects";

type Props = { params: Promise<{ locale: string }> };

const SITE = "https://gc-stats.app";
const DOCS = "https://docs.gc-stats.app";
const GITHUB = "https://github.com/Osthelia";

const API_EXAMPLE = `curl "${SITE}/api/valorant/v3/matches" \\
  -H "x-api-key: <your_key>"`;

const TOC = ["mission", "platform", "v2", "tools", "data", "impact", "principles", "next", "roadmap"] as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return projectMetadata(locale, "gc-stats");
}

function ExternalLink({ href, children }: { href: string; children: string }) {
  return (
    <a className="text-link" href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <ArrowUpRight aria-hidden="true" strokeWidth={1.6} />
    </a>
  );
}

export default async function GcStatsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const project = getProject("gc-stats")!;
  const discord = project.links.find((link) => link.key === "discord");
  const t = await getTranslations("projects");
  const d = await getTranslations("projects.detail.gcstats");

  const entries = <K extends string>(group: string, keys: readonly K[]) =>
    keys.map((key) => {
      const path: string = `${group}.${key}`;
      return { key, title: d(`${path}.title`), body: d(`${path}.body`) };
    });

  const withIcons = <K extends string>(group: string, icons: Record<K, typeof Mail>) =>
    entries(group, Object.keys(icons) as K[]).map((entry) => ({ ...entry, icon: icons[entry.key] }));

  const sectionProps = (key: (typeof TOC)[number], lead = true) => ({
    id: `project-${key}`,
    num: String(TOC.indexOf(key) + 1).padStart(2, "0"),
    eyebrow: d(`${key}Eyebrow`),
    title: d(`${key}Title`),
    lead: lead ? d(`${key}Lead`) : undefined,
  });

  const spotlight = (group: string, steps: string[]) => ({
    tag: d(`${group}.tag`),
    title: d(`${group}.title`),
    needLabel: d("needLabel"),
    need: d(`${group}.need`),
    note: d(`${group}.note`),
    steps: entries(`${group}.steps`, steps),
  });

  const facts = [
    { key: "coverage", value: "100%" },
    { key: "languages", value: "17" },
    { key: "datasets", value: "6" },
    { key: "widgets", value: "3" },
  ].map((fact) => ({ ...fact, label: d(`facts.${fact.key}`) }));

  const platform = withIcons("platform", {
    stats: BarChart3,
    brackets: Network,
    profiles: Users,
    calendar: CalendarDays,
    news: Newspaper,
    widgets: LayoutDashboard,
    bots: MessagesSquare,
  });

  const compareRows = ["clarity", "speed", "ux", "site", "database", "api", "opendata", "brackets"].map((key) => ({
    key,
    topic: d(`compare.rows.${key}.topic`),
    before: d(`compare.rows.${key}.before`),
    after: d(`compare.rows.${key}.after`),
  }));

  const timeline = entries("timeline", ["foundations", "open", "tools", "broadcast"]).map((entry) => ({
    ...entry,
    date: d(`timeline.${entry.key}.date`),
  }));

  const others = withIcons("others", {
    relay: History,
    liquipedia: Repeat,
    bracket: Network,
    duplicates: Copy,
  });

  const access = [
    { key: "portal", href: `${SITE}/${locale}/opendata` },
    { key: "api", href: DOCS },
    { key: "explorer", href: null },
  ];

  const impact = withIcons("impact", { casters: Mic, prep: ClipboardList, teams: Trophy, fans: Users });
  const principles = withIcons("principles", { code: BookOpen, hosting: Server, privacy: ShieldCheck, money: ClipboardList });

  return (
    <ProjectShell eyebrow={t("tags.gcstats")} title={project.name} lead={d("lead")}>
      <div className="project-hero">
        <div className="cta-row">
          <ButtonLink href={SITE}>
            {d("visit")}
            <ArrowUpRight aria-hidden="true" strokeWidth={1.6} />
          </ButtonLink>
          <ButtonLink href="#project-data" variant="secondary">
            {d("seeData")}
            <ArrowRight aria-hidden="true" strokeWidth={1.6} />
          </ButtonLink>
        </div>
        <div className="project-window">
          <ProjectPreview slug={project.slug} initials={project.initials} alt={t("previewAlt", { name: project.name })} />
        </div>
        <FactStrip label={d("factsLabel")} facts={facts} />
        <ProjectToc label={d("tocLabel")} items={TOC.map((key) => ({ id: `project-${key}`, label: d(`toc.${key}`) }))} />
      </div>

      <ProjectSection {...sectionProps("mission")}>
        <ProjectText paragraphs={[d("missionBody"), d("missionBody2")]} />
      </ProjectSection>

      <ProjectSection {...sectionProps("platform")}>
        <FeatureList items={platform} />
      </ProjectSection>

      <ProjectSection {...sectionProps("v2")}>
        <ProjectText paragraphs={[d("v2Body")]} />
        <CompareTable caption={d("compareCaption")} head={[d("compare.topic"), d("compare.before"), d("compare.after")]} rows={compareRows} />
        <h3 className="h3 project-subtitle">{d("timelineTitle")}</h3>
        <Timeline items={timeline} />
      </ProjectSection>

      <ProjectSection {...sectionProps("tools")}>
        <div className="tool-stack">
          <ToolSpotlight {...spotlight("watch", ["collect", "filter", "classify", "translate", "review", "publish"])}>
            <Link className="text-link" href="/ai-usage">
              {d("watch.aiLink")}
              <ArrowRight aria-hidden="true" strokeWidth={1.6} />
            </Link>
          </ToolSpotlight>
          <ToolSpotlight {...spotlight("changes", ["suggest", "diff", "review", "apply"])} />
          <ToolSpotlight {...spotlight("requests", ["suggest", "check", "message", "track"])} />
        </div>
        <h3 className="h3 project-subtitle">{d("othersTitle")}</h3>
        <FeatureList items={others} />
      </ProjectSection>

      <ProjectSection {...sectionProps("data")}>
        <StatusCards
          items={access.map(({ key, href }) => ({
            key,
            status: d(href ? "available" : "coming"),
            pending: !href,
            title: d(`access.${key}.title`),
            body: d(`access.${key}.body`),
            action: href ? <ExternalLink href={href}>{d(`access.${key}.link`)}</ExternalLink> : null,
          }))}
        />

        <h3 className="h3 project-subtitle">{d("datasetsTitle")}</h3>
        <dl className="dataset-list">
          {entries("datasets", ["tournaments", "teams", "players", "matches", "maps", "scoreboards"]).map((dataset) => (
            <div key={dataset.key}>
              <dt>{dataset.title}</dt>
              <dd>{dataset.body}</dd>
            </div>
          ))}
        </dl>

        <div className="data-details">
          <div>
            <h3 className="h3">{d("codeTitle")}</h3>
            <pre className="code-block" aria-label={d("codeLabel")} tabIndex={0}>
              <code>{API_EXAMPLE}</code>
            </pre>
          </div>
          <div>
            <h3 className="h3">{d("webhooksTitle")}</h3>
            <p className="muted">{d("webhooksBody")}</p>
            <h3 className="h3">{d("rulesTitle")}</h3>
            <p className="muted">{d("rulesBody")}</p>
          </div>
        </div>
      </ProjectSection>

      <ProjectSection {...sectionProps("impact")}>
        <CardGrid cards={impact} />
        <div className="project-listen">
          <h3 className="h3">{d("listenTitle")}</h3>
          <p>{d("listenBody")}</p>
          <div className="project-links">
            {discord ? <ExternalLink href={discord.href}>{d("listenLink")}</ExternalLink> : null}
            {project.email ? (
              <a className="text-link" href={`mailto:${project.email}`}>
                {d("write")}
                <Mail aria-hidden="true" strokeWidth={1.6} />
              </a>
            ) : null}
          </div>
        </div>
      </ProjectSection>

      <ProjectSection {...sectionProps("principles")}>
        <FeatureList items={principles} />
        <div className="project-links">
          <ExternalLink href={`${SITE}/${locale}/transparency`}>{d("transparencyLink")}</ExternalLink>
          <ExternalLink href={GITHUB}>{d("githubLink")}</ExternalLink>
        </div>
      </ProjectSection>

      <ProjectSection {...sectionProps("next")}>
        <ProjectText paragraphs={[d("nextBody")]} />
        <h3 className="h3 project-subtitle">{d("joinTitle")}</h3>
        <dl className="dataset-list">
          {entries("join", ["fix", "publish", "build", "contribute"]).map((way) => (
            <div key={way.key}>
              <dt>{way.title}</dt>
              <dd>{way.body}</dd>
            </div>
          ))}
        </dl>
      </ProjectSection>

      <ProjectSection {...sectionProps("roadmap")}>
        <StatusCards
          items={entries("roadmap", ["explorer", "lol", "widgets", "twitch", "vods", "livedata"]).map((entry) => {
            const pending = entry.key === "vods" || entry.key === "livedata";
            return { ...entry, pending, status: d(pending ? "studying" : "planned") };
          })}
        />
      </ProjectSection>

      <CtaBand title={d("ctaTitle")} body={d("ctaBody")}>
        <ButtonLink href={SITE} variant="dark">
          {d("visit")}
        </ButtonLink>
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
