import { useTranslations } from "next-intl";
import { ButtonLink } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/section-head";

/** Stand-in for pages that are not built yet, so no link of the site ends on a 404. */
export function ComingSoon({ title }: { title?: string }) {
  const t = useTranslations("comingSoon");
  return (
    <section className="section">
      <div className="container">
        <Eyebrow num="··">{t("eyebrow")}</Eyebrow>
        <h1 className="h2">{title ?? t("title")}</h1>
        <p className="lead mt-4 max-w-xl">{t("body")}</p>
        <div className="cta-row">
          <ButtonLink href="/" variant="secondary">
            {t("back")}
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}
