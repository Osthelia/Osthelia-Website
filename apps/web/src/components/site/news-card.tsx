import { ArrowRight } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { NewsRow } from "@osthelia/db";

/** Article card, used on the home page and on the news page. */
export async function NewsCard({ item }: { item: NewsRow }) {
  const [t, format] = await Promise.all([getTranslations("news"), getFormatter()]);
  const { title, excerpt } = item;
  return (
    <article className="card">
      {item.publishedAt ? <span className="tag">{format.dateTime(item.publishedAt, { dateStyle: "long" })}</span> : null}
      <h3 className="h3 mt-3" lang="en">
        {title}
      </h3>
      <p className="muted mt-3" lang="en">
        {excerpt}
      </p>
      <Link className="text-link mt-4" href={`/news/${item.slug}`} aria-label={t("readItem", { title })}>
        {t("read")}
        <ArrowRight aria-hidden="true" strokeWidth={1.6} />
      </Link>
    </article>
  );
}
