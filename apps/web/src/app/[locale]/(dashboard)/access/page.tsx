import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { DashboardProviders } from "@/components/dashboard/dashboard-providers";
import { TwoFactorSetup } from "@/components/dashboard/identity/two-factor-setup";
import { getDashboardAccess } from "@/lib/dashboard/access";
import { identityRequest } from "@/lib/identity/request";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@osthelia/dashboard-ui/components/card";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false, follow: false } };

/** An admin who already has a factor only needs to sign in with it. */
async function hasFactor() {
  const session = await identityRequest<{ user: { twoFactorEnabled?: boolean } } | null>("/get-session");
  if (session.ok && session.data?.user.twoFactorEnabled) return true;
  const passkeys = await identityRequest<unknown[]>("/passkey/list-user-passkeys");
  return passkeys.ok && passkeys.data.length > 0;
}

/** Where signed in visitors without access to the dashboard land. */
export default async function AccessPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const access = await getDashboardAccess();
  if (access === "allowed") redirect("/dashboard");
  if (access === "signedOut") redirect("/login#dashboard");
  const t = await getTranslations("dashboard.identity.access");
  const enroll = access === "weak" && !(await hasFactor());
  const message = access === "notAdmin" ? t("notAdmin") : access === "unavailable" ? t("unavailable") : enroll ? t("enroll") : t("signInStrong");

  return (
    <DashboardProviders locale={locale}>
      <main className="mx-auto flex min-h-svh w-full max-w-xl flex-col justify-center p-4">
        <Card>
          <CardHeader>
            <CardTitle>{t("title")}</CardTitle>
            <CardDescription>{message}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {enroll ? <TwoFactorSetup /> : null}
            <a href="/login#dashboard-reauth" className="text-sm font-medium text-primary underline underline-offset-4">
              {t("signInAgain")}
            </a>
          </CardContent>
        </Card>
      </main>
    </DashboardProviders>
  );
}
