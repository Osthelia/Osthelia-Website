import { Mail, MessageCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Eyebrow } from "@/components/ui/section-head";
import { EMAILS, SOCIALS } from "@/lib/site";
import { ContactForm } from "./contact-form";

export function Contact({ num }: { num: string }) {
  const t = useTranslations("contact");
  return (
    <section className="section" id="contact" aria-labelledby="contact-title">
      <div className="container contact-grid">
        <div className="contact-intro">
          <Eyebrow num={num}>{t("eyebrow")}</Eyebrow>
          <h2 id="contact-title" className="h2">
            {t("title")}
          </h2>
          <p className="lead">{t("lead")}</p>
          <ul className="contact-list">
            <li className="contact-item">
              <span className="value-icon">
                <Mail aria-hidden="true" strokeWidth={1.6} />
              </span>
              <span>
                <strong>{t("byEmail")}</strong>
                <a href={`mailto:${EMAILS.contactSection}`}>{EMAILS.contactSection}</a>
              </span>
            </li>
            <li className="contact-item">
              <span className="value-icon value-icon--rose">
                <MessageCircle aria-hidden="true" strokeWidth={1.6} />
              </span>
              <span>
                <strong>{t("discord")}</strong>
                <a href={SOCIALS.discord} target="_blank" rel="noopener noreferrer">
                  {t("discordValue")}
                </a>
              </span>
            </li>
          </ul>
        </div>
        <div className="card card--form">
          <ContactForm />
        </div>
      </div>
    </section>
  );
}
