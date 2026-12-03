import { Eye, Leaf, Lock, Scale, ShieldCheck, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { SectionHead } from "@/components/ui/section-head";
import { cn } from "@/lib/utils";

const VALUES = [
  { key: "inclusion", icon: Users, rose: false },
  { key: "ethics", icon: ShieldCheck, rose: true },
  { key: "equity", icon: Scale, rose: false },
  { key: "transparency", icon: Eye, rose: true },
  { key: "ecology", icon: Leaf, rose: false },
  { key: "privacy", icon: Lock, rose: true },
] as const;

export function Values() {
  const t = useTranslations("values");
  return (
    <section className="section section--soft" id="valeurs" aria-labelledby="values-title">
      <div className="container">
        <SectionHead id="values-title" num="02" eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />
        <div className="grid-3">
          {VALUES.map(({ key, icon: Icon, rose }) => (
            <article className="card value-card" key={key}>
              <span className={cn("value-icon", rose && "value-icon--rose")}>
                <Icon aria-hidden="true" strokeWidth={1.6} />
              </span>
              <h3 className="h3">{t(`items.${key}.title`)}</h3>
              <p>{t(`items.${key}.body`)}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
