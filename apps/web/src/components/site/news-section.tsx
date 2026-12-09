import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { SectionHead } from "@/components/ui/section-head";
import type { listPublicNews } from "@/db/queries";
import { Link } from "@/i18n/navigation";
import { NewsCard } from "./news-card";

export type HomeNews = Awaited<ReturnType<typeof listPublicNews>>;

/** Latest articles featured on the home page. Hidden when there is none. */
export async function NewsSection({ items, num }: { items: HomeNews; num: string }) {
  if (items.length === 0) return null;

  const t = await getTranslations("news");
  return (
    <section className="section" id="news" aria-labelledby="news-title">
      <div className="container">
        <SectionHead id="news-title" num={num} eyebrow={t("eyebrow")} title={t("homeTitle")} lead={t("homeLead")} />
        <div className="grid-3">
          {items.map((item) => (
            <NewsCard key={item.id} item={item} />
          ))}
        </div>
        <div className="cta-row mt-8">
          <Link className="text-link" href="/news">
            {t("all")}
            <ArrowRight aria-hidden="true" strokeWidth={1.6} />
          </Link>
        </div>
      </div>
    </section>
  );
}
