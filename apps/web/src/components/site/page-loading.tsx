import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

export function PageLoading() {
  const t = useTranslations("common");
  return (
    <section className="section">
      <div className="container flex justify-center py-24" role="status">
        <Loader2 className="size-8 animate-spin text-[#6e35c8]" aria-hidden="true" />
        <span className="sr-only">{t("loading")}</span>
      </div>
    </section>
  );
}
