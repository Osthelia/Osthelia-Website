import type { AccountOrganization, Profile } from "@osthelia/id-contract";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Organizations } from "@/components/site/organizations";
import { PageHead } from "@/components/ui/page-head";
import { type AppLocale } from "@/i18n/routing";
import { identityRequest } from "@/lib/identity/request";

type Props = { params: Promise<{ locale: string }> };

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as AppLocale, namespace: "organizations" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function OrganizationsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("organizations");
  const [profile, organizations] = await Promise.all([identityRequest<Profile>("/profile"), identityRequest<AccountOrganization[]>("/organizations/mine")]);
  if (!profile.ok && profile.status === 401) redirect("/login#organizations");

  return (
    <section className="section">
      <div className="container">
        <PageHead eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />
        {profile.ok && organizations.ok ? (
          <Organizations organizations={organizations.data} userId={profile.data.id} />
        ) : (
          <p className="lead" role="alert">
            {t("unavailable")}
          </p>
        )}
      </div>
    </section>
  );
}
