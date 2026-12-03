import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { ComingSoon } from "@/components/site/coming-soon";
import { routing } from "@/i18n/routing";
import { getProject, PROJECTS } from "@/lib/projects";

export const dynamicParams = false;

export function generateStaticParams() {
  return routing.locales.flatMap((locale) => PROJECTS.map((project) => ({ locale, slug: project.slug })));
}

export default async function ProjectPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const project = getProject(slug);
  if (!project) notFound();
  return <ComingSoon title={project.name} />;
}
