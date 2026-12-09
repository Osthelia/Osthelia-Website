import { setRequestLocale } from "next-intl/server";
import { About } from "@/components/site/about";
import { Contact } from "@/components/site/contact";
import { Hero } from "@/components/site/hero";
import { NewsSection, type HomeNews } from "@/components/site/news-section";
import { Projects } from "@/components/site/projects";
import { Sponsors } from "@/components/site/sponsors";
import { Values } from "@/components/site/values";
import { listPublicNews } from "@/db/queries";
import { reportError } from "@/lib/monitoring/report-error";

// News and sponsors come from the database, which is not available at build time.
export const dynamic = "force-dynamic";

const HOME_NEWS_LIMIT = 3;

/** An unreachable database hides the news section instead of breaking the page. */
async function loadHomeNews(): Promise<HomeNews> {
  try {
    return await listPublicNews({ homeOnly: true, limit: HOME_NEWS_LIMIT });
  } catch (error) {
    reportError("[home] could not load the news", error);
    return [];
  }
}

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const news = await loadHomeNews();
  // The news section is skipped when empty, so the numbers after it shift.
  const hasNews = news.length > 0;

  return (
    <>
      <Hero />
      <About />
      <Values />
      <Projects />
      <NewsSection items={news} num="04" />
      <Sponsors num={hasNews ? "05" : "04"} />
      <Contact num={hasNews ? "06" : "05"} />
    </>
  );
}
