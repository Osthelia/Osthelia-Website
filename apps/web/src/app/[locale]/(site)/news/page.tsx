import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { NewsCard } from "@/components/site/news-card";
import { PageHead } from "@/components/ui/page-head";
import { listPublicNews } from "@/db/queries";
import { type AppLocale } from "@/i18n/routing";
import { reportError } from "@/lib/monitoring/report-error";

type Props = { params: Promise<{ locale: string }> };

// Articles are edited in the dashboard, so the page is rendered on each request.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as AppLocale, namespace: "news" });
  return { title: t("title"), description: t("lead") };
}

async function loadNews() {
  try {
    return await listPublicNews();
  } catch (error) {
    reportError("[news] could not load the articles", error);
    return null;
  }
}

export default async function NewsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("news");
  const items = await loadNews();

  return (
    <section className="section">
      <div className="container">
        <PageHead eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />
        {items === null ? (
          <p className="card muted" role="status">
            {t("unavailable")}
          </p>
        ) : items.length === 0 ? (
          <p className="card muted" role="status">
            {t("empty")}
          </p>
        ) : (
          <div className="grid-3">
            {items.map((item) => (
              <NewsCard key={item.id} item={item} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
