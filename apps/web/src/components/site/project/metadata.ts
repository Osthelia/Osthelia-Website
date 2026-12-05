import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import type { AppLocale } from "@/i18n/routing";
import { getProject } from "@/lib/projects";

/** Title and description of a project page, from the project registry and its messages. */
export async function projectMetadata(locale: string, slug: string): Promise<Metadata> {
  const project = getProject(slug);
  if (!project) return {};
  const t = await getTranslations({ locale: locale as AppLocale, namespace: "projects" });
  return { title: project.name, description: t(`descriptions.${project.tagKey}`) };
}
