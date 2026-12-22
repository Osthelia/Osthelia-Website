"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";

const REAUTH_URL = "/login#dashboard-reauth";

/** Shown when the session is too old to make changes. */
export function SignInAgain() {
  const t = useTranslations("dashboard.identity");
  return (
    <span>
      {t("signInAgain")}{" "}
      <a href={REAUTH_URL} className="font-medium underline underline-offset-4 active:opacity-60">
        {t("goToLogin")}
      </a>{" "}
      {t("thenRepeat")}
    </span>
  );
}

/** The same as a toast, for actions without a form. */
export function useSignInAgainToast() {
  const t = useTranslations("dashboard.identity");
  return () =>
    toast.error(t("signInAgain"), { action: { label: t("goToLogin"), onClick: () => window.location.assign(new URL(REAUTH_URL, window.location.origin)) } });
}

/** Reports a failed deletion, with a way to sign in again when that is the reason. */
export function useDeleteFailed() {
  const common = useTranslations("dashboard.common");
  const signInAgain = useSignInAgainToast();
  return (result: { ok: boolean; reason?: string } | null) => {
    if (result?.reason === "stale") signInAgain();
    else toast.error(common("deleteFailed"));
  };
}
