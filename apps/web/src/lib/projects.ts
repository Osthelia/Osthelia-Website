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
];

export function getProject(slug: string): Project | undefined {
  return PROJECTS.find((project) => project.slug === slug);
}
