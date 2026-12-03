import { useTranslations } from "next-intl";
import { ButtonLink } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/section-head";

export function ComingSoonBack({ title, body }: { title: string; body: string }) {
  const t = useTranslations("comingSoon");
  return (
    <section className="section">
      <div className="container">
        <Eyebrow num="404">Osthelia</Eyebrow>
        <h1 className="h2">{title}</h1>
        <p className="lead mt-4 max-w-xl">{body}</p>
        <div className="cta-row">
          <ButtonLink href="/" variant="secondary">
            {t("back")}
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}
