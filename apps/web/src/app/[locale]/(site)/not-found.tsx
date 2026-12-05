import { useTranslations } from "next-intl";
import { ComingSoonBack } from "@/components/site/not-found-body";

export default function NotFound() {
  const t = useTranslations("notFound");
  return <ComingSoonBack title={t("title")} body={t("body")} />;
}
