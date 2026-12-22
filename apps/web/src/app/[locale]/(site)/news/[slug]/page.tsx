import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { PageHead } from "@/components/ui/page-head";
import { getLiveNewsBySlug, getNewsBySlug } from "@/db/queries";
import { Link } from "@/i18n/navigation";
import { hasDashboardAccess } from "@/lib/dashboard/access";
import { reportError } from "@/lib/monitoring/report-error";

type Props = { params: Promise<{ locale: string; slug: string }> };

// Articles are edited in the dashboard, so the page is rendered on each request.
export const dynamic = "force-dynamic";

/** A live article, or an unpublished one (draft, scheduled) when the visitor has access to the dashboard. */
async function loadArticle(slug: string) {
  try {
    const live = await getLiveNewsBySlug(slug);
    if (live) return { article: live, preview: false };
    const article = (await hasDashboardAccess()) ? await getNewsBySlug(slug) : null;
    return article ? { article, preview: true } : null;
  } catch (error) {
    reportError("[news] could not load the article", error);
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const loaded = await loadArticle(slug);
  if (!loaded) return {};
  const { article, preview } = loaded;
  const { title, excerpt } = article;
  // A preview and an unlisted article are reachable by their link only, so search engines must not index them.
  return { title, description: excerpt, robots: preview || article.visibility === "unlisted" ? { index: false, follow: false } : undefined };
}

export default async function NewsArticlePage({ params }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const [t, format, loaded] = await Promise.all([getTranslations("news"), getFormatter(), loadArticle(slug)]);
  if (!loaded) notFound();
  const { article, preview } = loaded;
  const { title, excerpt, content } = article;

  return (
    <section className="section">
      <div className="container">
        {preview ? (
          <p className="card mb-6" role="status">
            {t("previewNotice")}
          </p>
        ) : null}
        {/* Articles are written in English whatever the site language */}
        <div lang="en">
          <PageHead eyebrow={article.publishedAt ? format.dateTime(article.publishedAt, { dateStyle: "long" }) : t("eyebrow")} title={title} lead={excerpt} />
          {/* Cleaned on save by the server */}
          <div className="news-content max-w-[72ch]" dangerouslySetInnerHTML={{ __html: content }} />
        </div>
        <div className="cta-row mt-8">
          <Link className="text-link" href="/news">
            <ArrowLeft aria-hidden="true" strokeWidth={1.6} />
            {t("back")}
          </Link>
        </div>
      </div>
    </section>
  );
}
