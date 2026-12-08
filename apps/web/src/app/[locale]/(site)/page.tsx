import { setRequestLocale } from "next-intl/server";
import { About } from "@/components/site/about";
import { Contact } from "@/components/site/contact";
import { Hero } from "@/components/site/hero";
import { Projects } from "@/components/site/projects";
import { Sponsors } from "@/components/site/sponsors";
import { Values } from "@/components/site/values";

// Sponsors come from the database, which is not available at build time.
export const dynamic = "force-dynamic";

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <>
      <Hero />
      <About />
      <Values />
      <Projects />
      <Sponsors />
      <Contact />
    </>
  );
}
