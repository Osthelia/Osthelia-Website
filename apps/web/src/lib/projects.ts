import { SOCIALS } from "@/lib/site";

export type Project = {
  slug: string;
  name: string;
  initials: string;
  /** Key under `projects.tags` and `projects.descriptions` in the messages. */
  tagKey: "gcstats" | "gcscouting";
  /** External links shown as chips, in order. A project without any shows none. */
  links: { key: "website" | "discord" | "x"; href: string }[];
  /** Public contact address of the project, shown on its page. */
  email?: string;
  /** Shows the "complete rework in progress" notice on the project page. */
  rework?: boolean;
};

export const PROJECTS: Project[] = [
  {
    slug: "gc-stats",
    name: "GC Stats",
    initials: "GC",
    tagKey: "gcstats",
    links: [
      { key: "website", href: "https://gc-stats.app" },
      { key: "discord", href: SOCIALS.discord },
    ],
    email: "contact@gc-stats.app",
  },
  {
    slug: "gc-scouting",
    name: "GC Scouting",
    initials: "GS",
    tagKey: "gcscouting",
    links: [
      { key: "website", href: "https://scouting.gc-stats.app" },
      { key: "discord", href: SOCIALS.discord },
    ],
    rework: true,
  },
];

export function getProject(slug: string): Project | undefined {
  return PROJECTS.find((project) => project.slug === slug);
}
