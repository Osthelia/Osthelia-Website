"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toDataURL } from "qrcode";
import { useState, type FormEvent } from "react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@osthelia/dashboard-ui/components/button";
import { Input } from "@osthelia/dashboard-ui/components/input";

type Setup = { qr: string; secret: string; backupCodes: string[] };

/** Called from the browser, which receives the cookie of the new session. */
async function post<T>(path: string, body: unknown): Promise<T | null> {
  const response = await fetch(`/o-id/two-factor/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  return response?.ok ? ((await response.json()) as T) : null;
}

/** Turns on two factor authentication: password, then the QR code, then a first code. */
export function TwoFactorSetup() {
  const t = useTranslations("dashboard.identity.access");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [error, setError] = useState<"password" | "code" | null>(null);
  const [pending, setPending] = useState(false);
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("value") ?? "").trim();
    const step = setup ? "code" : "password";
    if (!value) return setError(step);
    setPending(true);
    setError(null);
    if (setup) {
      if (await post("verify-totp", { code: value })) return router.push("/dashboard");
      setError("code");
    } else {
      const result = await post<{ totpURI: string; backupCodes: string[] }>("enable", { password: value });
      if (!result) setError("password");
      else {
        setSetup({
          qr: await toDataURL(result.totpURI, { margin: 1, width: 200 }),
          secret: new URL(result.totpURI).searchParams.get("secret") ?? "",
          backupCodes: result.backupCodes,
        });
      }
    }
    setPending(false);
  }

  return (
    <div className="flex flex-col gap-4">
      {setup ? (
        <>
          <p className="text-sm">{t("scan")}</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- generated in the browser */}
          <img src={setup.qr} alt={t("qrAlt")} width={200} height={200} className="self-center rounded-md" />
          <code className="text-center font-mono text-xs break-all">{setup.secret}</code>
          <p className="text-sm">{t("backupCodes")}</p>
          <ul className="grid grid-cols-2 gap-1 font-mono text-sm">
            {setup.backupCodes.map((code) => (
              <li key={code}>{code}</li>
            ))}
          </ul>
        </>
      ) : null}
      <form key={setup ? "code" : "password"} onSubmit={submit} noValidate className="flex flex-col gap-2">
        <label htmlFor="two-factor-value" className="text-sm font-medium">
          {setup ? t("code") : t("password")}
          <span className="text-destructive" aria-hidden="true">
            {" *"}
          </span>
        </label>
        <Input
          id="two-factor-value"
          name="value"
          type={setup ? "text" : "password"}
          inputMode={setup ? "numeric" : undefined}
          autoComplete={setup ? "one-time-code" : "current-password"}
          aria-invalid={!!error}
        />
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error === "password" ? t("wrongPassword") : t("wrongCode")}
          </p>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {setup ? t("confirm") : t("start")}
        </Button>
      </form>
      {setup ? null : <p className="text-xs text-muted-foreground">{t("noPassword")}</p>}
    </div>
  );
}
