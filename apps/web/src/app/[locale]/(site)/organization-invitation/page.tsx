import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { InvitationAnswer } from "@/components/site/invitation-answer";
import { PageHead } from "@/components/ui/page-head";
import { type AppLocale } from "@/i18n/routing";
import { identityRequest } from "@/lib/identity/request";

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ token?: string }> };

export const dynamic = "force-dynamic";

// Refusals that leave the invitation valid.
const REFUSALS = ["YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION", "EMAIL_VERIFICATION_REQUIRED_FOR_INVITATION"] as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as AppLocale, namespace: "organizations" });
  return { title: t("invitationTitle"), robots: { index: false, follow: false } };
}

export default async function OrganizationInvitationPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("organizations");
  const { token } = await searchParams;
  const invitation = token ? await identityRequest<{ organizationName: string }>(`/organization/get-invitation?id=${encodeURIComponent(token)}`) : null;
  if (token && invitation && !invitation.ok && invitation.status === 401) redirect(`/login#organization-invitation&token=${encodeURIComponent(token)}`);
  const refusal = REFUSALS.find((code) => invitation && !invitation.ok && invitation.code === code);

  return (
    <section className="section">
      <div className="container">
        <PageHead
          eyebrow={t("eyebrow")}
          title={t("invitationTitle")}
          lead={invitation?.ok ? invitation.data.organizationName : refusal ? t(`error.${refusal}`) : t("invitationGone")}
        />
        {invitation?.ok && token ? <InvitationAnswer invitationId={token} /> : null}
      </div>
    </section>
  );
}
