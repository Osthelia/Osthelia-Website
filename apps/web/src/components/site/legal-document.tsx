import { Mail } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { PageHead } from "@/components/ui/page-head";
import { Link } from "@/i18n/navigation";
import { BOARD_EMAIL, CONTACT_EMAIL, LEGAL_UPDATED_AT } from "@/lib/site";

type Section = {
  id: string;
  title: string;
  paragraphs: string[];
  items?: string[];
  mail?: "contact" | "board";
  link?: "privacy";
};

type Namespace = "legalNotice" | "privacy" | "aiUsage";

const MAILS = { contact: CONTACT_EMAIL, board: BOARD_EMAIL };

/** Text page (legal notice, privacy, AI usage) rendered from the `sections` array of a messages namespace. */
export function LegalDocument({ namespace }: { namespace: Namespace }) {
  const t = useTranslations(namespace);
  const legal = useTranslations("legal");
  const format = useFormatter();
  const sections = t.raw("sections") as Section[];
  const updated = format.dateTime(new Date(LEGAL_UPDATED_AT), { dateStyle: "long", timeZone: "UTC" });

  return (
    <section className="section">
      <div className="container">
        <PageHead eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />
        <p className="legal-updated">
          <span className="tag">{legal("updated", { date: updated })}</span>
        </p>

        <div className="legal-sections">
          {sections.map((section) => (
            <article className="legal-section" key={section.id} aria-labelledby={`${namespace}-${section.id}`}>
              <h2 className="h3" id={`${namespace}-${section.id}`}>
                {section.title}
              </h2>
              <div className="legal-body">
                {section.paragraphs.map((text) => (
                  <p className="muted" key={text}>
                    {text}
                  </p>
                ))}
                {section.items ? (
                  <ul className="legal-list">
                    {section.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : null}
                {section.mail ? (
                  <a className="legal-mail" href={`mailto:${MAILS[section.mail]}`}>
                    <Mail aria-hidden="true" strokeWidth={1.6} />
                    {legal("writeUs", { email: MAILS[section.mail] })}
                  </a>
                ) : null}
                {section.link ? (
                  <Link className="legal-mail" href={`/${section.link}`}>
                    {legal("privacyLink")}
                  </Link>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
