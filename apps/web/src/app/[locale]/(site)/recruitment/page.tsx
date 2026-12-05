import { Gamepad2, Heart, Mail, MessageCircle, Scale, Sprout, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ButtonLink } from "@/components/ui/button";
import { PositionCard } from "@/components/site/position-card";
import { PageHead } from "@/components/ui/page-head";
import { SectionHead } from "@/components/ui/section-head";
import { listOpenPositions } from "@/db/queries";
import { type AppLocale } from "@/i18n/routing";
import { CONTACT_EMAIL, SOCIALS } from "@/lib/site";
import { cn } from "@/lib/utils";
import { POSITION_AREAS } from "@osthelia/db/options";
import { reportError } from "@/lib/monitoring/report-error";

type Props = { params: Promise<{ locale: string }> };

// Positions are edited in the dashboard, so the page is rendered on each request.
export const dynamic = "force-dynamic";

const EXPECTATIONS: { key: string; icon: LucideIcon }[] = [
  { key: "passion", icon: Heart },
  { key: "scene", icon: Gamepad2 },
  { key: "values", icon: Scale },
  { key: "pace", icon: Sprout },
];

const STEPS = ["choose", "write", "talk"] as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as AppLocale, namespace: "recruitment" });
  return { title: t("title"), description: t("lead") };
}

async function loadPositions() {
  try {
    return await listOpenPositions();
  } catch (error) {
    reportError("[recruitment] could not load the positions", error);
    return null;
  }
}

export default async function RecruitmentPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("recruitment");
  const positions = await loadPositions();

  const mailto = (subject: string) => `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`;
  const groups = POSITION_AREAS.map((area) => ({ area, items: (positions ?? []).filter((position) => position.area === area) })).filter(
    (group) => group.items.length > 0,
  );

  return (
    <>
      <section className="section">
        <div className="container">
          <PageHead eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />

          <SectionHead id="expectations-title" num="01" eyebrow={t("expectations.eyebrow")} title={t("expectations.title")} lead={t("expectations.lead")} />
          <div className="grid-4" role="list">
            {EXPECTATIONS.map(({ key, icon: Icon }, index) => (
              <article className="card value-card" key={key} role="listitem">
                <span className={cn("value-icon", index % 2 === 1 && "value-icon--rose")}>
                  <Icon aria-hidden="true" strokeWidth={1.6} />
                </span>
                <h3 className="h3">{t(`expectations.items.${key}.title`)}</h3>
                <p>{t(`expectations.items.${key}.body`)}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section section--soft" aria-labelledby="apply-title">
        <div className="container">
          <SectionHead id="apply-title" num="02" eyebrow={t("apply.eyebrow")} title={t("apply.title")} lead={t("apply.lead")} />
          <ol className="grid-3">
            {STEPS.map((step, index) => (
              <li className="card" key={step}>
                <span className="tag tag--accent">{String(index + 1).padStart(2, "0")}</span>
                <h3 className="h3 mt-3">{t(`apply.steps.${step}.title`)}</h3>
                <p className="muted mt-3">{t(`apply.steps.${step}.body`)}</p>
              </li>
            ))}
          </ol>
          <div className="partner-band mt-12">
            <div className="band-grid" aria-hidden="true" />
            <div>
              <h3 className="h3">{t("apply.bandTitle")}</h3>
              <p>{t("apply.bandBody", { email: CONTACT_EMAIL })}</p>
            </div>
            <div className="cta-row">
              <ButtonLink href={mailto(t("apply.spontaneousSubject"))} variant="dark">
                <Mail aria-hidden="true" strokeWidth={1.6} />
                {t("apply.mail")}
              </ButtonLink>
              <ButtonLink href={SOCIALS.discord} variant="secondary">
                <MessageCircle aria-hidden="true" strokeWidth={1.6} />
                {t("apply.discord")}
              </ButtonLink>
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="positions" aria-labelledby="positions-title">
        <div className="container">
          <SectionHead id="positions-title" num="03" eyebrow={t("positions.eyebrow")} title={t("positions.title")} lead={t("positions.lead")} />

          {positions === null ? (
            <p className="card muted" role="status">
              {t("positions.unavailable")}
            </p>
          ) : groups.length === 0 ? (
            <p className="card muted" role="status">
              {t("positions.empty")}
            </p>
          ) : (
            groups.map(({ area, items }) => (
              <div className="team-group" key={area} role="group" aria-labelledby={`positions-${area}`}>
                <h3 id={`positions-${area}`} className="team-group-title">
                  {t(`positions.areas.${area}`)}
                </h3>
                <div className="grid-3">
                  {items.map((position) => {
                    const { title, description } = position;
                    return (
                      <PositionCard key={position.id} title={title} description={description} applyHref={mailto(t("positions.applySubject", { title }))} />
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </>
  );
}
