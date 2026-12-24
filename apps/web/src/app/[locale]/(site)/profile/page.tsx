import { Info } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import type { Profile } from "@osthelia/id-contract";
import { AccountSecurity, type Passkey } from "@/components/site/account-security";
import { ProfileForm } from "@/components/site/profile-form";
import { ProfilePicture } from "@/components/site/profile-picture";
import { ButtonLink } from "@/components/ui/button";
import { PageHead } from "@/components/ui/page-head";
import { type AppLocale } from "@/i18n/routing";
import { getDashboardAccess } from "@/lib/dashboard/access";
import { identityRequest } from "@/lib/identity/request";
import { toProfileInput } from "@/lib/profile";

type Props = { params: Promise<{ locale: string }> };

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as AppLocale, namespace: "profile" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function ProfilePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("profile");
  const profile = await identityRequest<Profile>("/profile");
  if (!profile.ok && profile.status === 401) redirect("/login#profile");
  // Admins still waiting for their second factor are sent on to it by the dashboard.
  const access = profile.ok ? await getDashboardAccess() : "unavailable";
  const security = profile.ok
    ? await Promise.all([
        identityRequest<{ user: { twoFactorEnabled?: boolean } } | null>("/get-session"),
        identityRequest<{ providerId: string }[]>("/list-accounts"),
        identityRequest<Passkey[]>("/passkey/list-user-passkeys"),
      ])
    : null;

  return (
    <section className="section">
      <div className="container">
        <PageHead eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")} />
        {profile.ok ? (
          <div className="profile-panel">
            <p className="profile-shared">
              <Info aria-hidden="true" strokeWidth={1.6} />
              <span>{t("shared")}</span>
            </p>
            <ProfilePicture name={profile.data.name} src={profile.data.picture} />
            <div className="profile-head">
              <div>
                <h2 className="h3">{profile.data.name}</h2>
                <p className="muted">{profile.data.email}</p>
              </div>
              <ButtonLink href="/organizations" variant="secondary" small>
                {t("organizations")}
              </ButtonLink>
              {access === "allowed" || access === "weak" ? (
                <ButtonLink href="/dashboard" variant="secondary" small>
                  {t("dashboard")}
                </ButtonLink>
              ) : null}
            </div>
            <ProfileForm initial={toProfileInput(profile.data)} />
            {security?.[0].ok && security[1].ok && security[2].ok ? (
              <AccountSecurity
                twoFactorEnabled={security[0].data?.user.twoFactorEnabled === true}
                hasPassword={security[1].data.some((account) => account.providerId === "credential")}
                passkeys={security[2].data}
              />
            ) : (
              <p className="lead" role="alert">
                {t("unavailable")}
              </p>
            )}
          </div>
        ) : (
          <p className="lead" role="alert">
            {t("unavailable")}
          </p>
        )}
      </div>
    </section>
  );
}
