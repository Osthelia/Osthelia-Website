import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ComingSoon } from "@/components/site/coming-soon";
import { ProjectDetail } from "@/components/site/project-detail";
import { type AppLocale, routing } from "@/i18n/routing";
import { getProject, PROJECTS } from "@/lib/projects";

type Props = { params: Promise<{ locale: string; slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return routing.locales.flatMap((locale) => PROJECTS.map((project) => ({ locale, slug: project.slug })));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const project = getProject(slug);
  if (!project) return {};
  const t = await getTranslations({ locale: locale as AppLocale, namespace: "projects" });
  return { title: project.name, description: t(`descriptions.${project.tagKey}`) };
}

export default async function ProjectPage({ params }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const project = getProject(slug);
  if (!project) notFound();
  if (project.tagKey !== "gcstats") return <ComingSoon title={project.name} />;
  return <ProjectDetail project={project} />;
}
