import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageTitle } from "@/components/dashboard/page-title";
import { Playground } from "@/components/dashboard/playground";

export default async function PlaygroundPage() {
  // Test page for the UI kit, not meant to be reachable in production.
  if (process.env.NODE_ENV === "production") notFound();
  const t = await getTranslations("dashboard.playground");
  return (
    <>
      <PageTitle title={t("title")} lead={t("lead")} />
      <Playground />
    </>
  );
}
