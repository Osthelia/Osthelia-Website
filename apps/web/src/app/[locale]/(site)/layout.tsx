import { getTranslations, setRequestLocale } from "next-intl/server";
import { Footer } from "@/components/site/footer";
import { Header } from "@/components/site/header";
import { SupportProvider } from "@/components/site/support-dialog";

export default async function SiteLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "common" });

  return (
    <SupportProvider>
      <a className="skip" href="#contenu">
        {t("skipToContent")}
      </a>
      <Header showLogin={!!process.env.OSTHELIA_ID_INTERNAL_URL} />
      <main id="contenu">{children}</main>
      <Footer />
    </SupportProvider>
  );
}
