export type Project = {
  slug: string;
  name: string;
  initials: string;
  /** Key under `projects.tags` and `projects.descriptions` in the messages. */
  tagKey: "gcstats" | "gcscouting";
  /** External links shown as chips, in order. A project without any shows none. */
  links: { key: "website" | "discord" | "x"; href: string }[];
};

export const PROJECTS: Project[] = [];

export function getProject(slug: string): Project | undefined {
  return PROJECTS.find((project) => project.slug === slug);
}
