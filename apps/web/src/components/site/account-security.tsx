"use client";

import { KeyRound, Loader2, Trash2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { toDataURL } from "qrcode";
import { useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "@/i18n/navigation";
import { FieldError, FormAlert, RequiredStar } from "./form-parts";
import { Modal } from "./modal";

export type Passkey = { id: string; name?: string | null; createdAt: string };

type Failure = "reauth" | "strongRequired" | "failed" | "unsupported" | "cancelled";
type ApiResult<T> = { ok: true; data: T } | { ok: false; code?: string };

// Called from the browser, which receives the cookie of a replaced session. Osthelia ID checks every value.
async function api<T>(path: string, body?: unknown): Promise<ApiResult<T>> {
  try {
    const response = await fetch(`/o-id/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    return response.ok ? { ok: true, data: data as T } : { ok: false, code: data?.code };
  } catch {
    return { ok: false };
  }
}

const failureOf = (code?: string): Failure => (code === "SESSION_NOT_FRESH" ? "reauth" : code === "TWO_FACTOR_REQUIRED" ? "strongRequired" : "failed");

function Alert({ failure }: { failure: Failure | null }) {
  const t = useTranslations("profile.security");
  if (!failure) return null;
  return <FormAlert>{failure === "reauth" ? t.rich("reauth", { link: (chunks) => <a href="/login#profile-reauth">{chunks}</a> }) : t(failure)}</FormAlert>;
}

/** One required value, such as the password, a code or a name. */
function ValueForm({
  id,
  label,
  type = "text",
  autoComplete,
  inputMode,
  submitLabel,
  missing,
  pending,
  error,
  onSubmit,
  children,
}: {
  id: string;
  label: string;
  type?: "text" | "password";
  autoComplete: string;
  inputMode?: "numeric";
  submitLabel: string;
  missing: string;
  pending: boolean;
  error?: string;
  onSubmit: (value: string) => void;
  children?: ReactNode;
}) {
  const [value, setValue] = useState("");
  const [empty, setEmpty] = useState(false);
  const message = empty ? missing : error;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Passwords are sent as typed.
    const sent = type === "password" ? value : value.trim();
    setEmpty(!sent);
    if (sent) onSubmit(sent);
  }

  return (
    <form className="form" onSubmit={submit} noValidate>
      <div className="field">
        <label className="label" htmlFor={id}>
          {label}
          <RequiredStar />
        </label>
        <input
          id={id}
          className={message ? "input input--error" : "input"}
          type={type}
          autoComplete={autoComplete}
          inputMode={inputMode}
          value={value}
          aria-invalid={!!message}
          aria-describedby={`${id}-msg`}
          onChange={(event) => setValue(event.target.value)}
        />
        <FieldError id={id}>{message}</FieldError>
      </div>
      <div className="security-actions">
        <button className="btn btn--primary btn--sm" type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden="true" strokeWidth={1.6} /> : null}
          {submitLabel}
        </button>
        {children}
      </div>
    </form>
  );
}

type Action = "enable" | "disable" | "codes";
type Setup = { qr: string; secret: string };

function TwoFactor({ enabled, hasPassword }: { enabled: boolean; hasPassword: boolean }) {
  const t = useTranslations("profile.security");
  const router = useRouter();
  const [action, setAction] = useState<Action | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [done, setDone] = useState<"turnedOn" | "turnedOff" | null>(null);
  const [error, setError] = useState<"wrongPassword" | "wrongCode" | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pending, setPending] = useState(false);

  function reset() {
    setAction(null);
    setSetup(null);
    setError(null);
    setFailure(null);
  }

  function refused(code?: string) {
    if (code === "INVALID_PASSWORD") setError("wrongPassword");
    else if (code === "INVALID_CODE") setError("wrongCode");
    else setFailure(failureOf(code));
  }

  async function run(chosen: Action, password?: string) {
    setPending(true);
    setError(null);
    setFailure(null);
    const body = password ? { password } : {};
    if (chosen === "disable") {
      const result = await api("two-factor/disable", body);
      if (!result.ok) refused(result.code);
      else {
        reset();
        setCodes(null);
        setDone("turnedOff");
        router.refresh();
      }
    } else if (chosen === "codes") {
      const result = await api<{ backupCodes: string[] }>("two-factor/generate-backup-codes", body);
      if (!result.ok) refused(result.code);
      else {
        reset();
        setCodes(result.data.backupCodes);
      }
    } else {
      const result = await api<{ totpURI: string; backupCodes: string[] }>("two-factor/enable", body);
      if (!result.ok) refused(result.code);
      else {
        setSetup({
          qr: await toDataURL(result.data.totpURI, { margin: 1, width: 200 }),
          secret: new URL(result.data.totpURI).searchParams.get("secret") ?? "",
        });
        setCodes(result.data.backupCodes);
      }
    }
    setPending(false);
  }

  async function confirm(code: string) {
    setPending(true);
    setError(null);
    const result = await api("two-factor/verify-totp", { code });
    if (!result.ok) refused(result.code);
    else {
      reset();
      setDone("turnedOn");
      router.refresh();
    }
    setPending(false);
  }

  /** Accounts without a password start right away. */
  function start(chosen: Action) {
    reset();
    setCodes(null);
    setDone(null);
    setAction(chosen);
    if (!hasPassword && chosen !== "disable") void run(chosen);
  }

  /** Codes of a setup that was never confirmed are useless. */
  function abandon() {
    if (setup) setCodes(null);
    reset();
  }

  const cancel = (
    <button className="btn btn--secondary btn--sm" type="button" onClick={abandon}>
      {t("cancel")}
    </button>
  );

  return (
    <div className="security-block">
      <h3 className="h3">{t("twoFactorTitle")}</h3>
      <p className="muted">{enabled ? t("twoFactorOn") : t("twoFactorOff")}</p>
      {done ? (
        <p className="help" role="status">
          {t(done)}
        </p>
      ) : null}
      <Alert failure={failure} />

      {setup ? (
        <>
          <p>{t("scan")}</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- generated in the browser */}
          <img className="security-qr" src={setup.qr} alt={t("qrAlt")} width={200} height={200} />
          <p className="help">{t("secretLabel")}</p>
          <code className="security-secret">{setup.secret}</code>
        </>
      ) : null}
      {codes ? (
        <>
          <p>{t("codesLead")}</p>
          <ul className="security-codes">
            {codes.map((code) => (
              <li key={code}>{code}</li>
            ))}
          </ul>
        </>
      ) : null}

      {setup ? (
        <ValueForm
          key="code"
          id="security-code"
          label={t("code")}
          autoComplete="one-time-code"
          inputMode="numeric"
          submitLabel={t("confirm")}
          missing={t("codeMissing")}
          pending={pending}
          error={error ? t(error) : undefined}
          onSubmit={(value) => void confirm(value)}
        >
          {cancel}
        </ValueForm>
      ) : action && hasPassword ? (
        <ValueForm
          key={action}
          id="security-password"
          label={t("password")}
          type="password"
          autoComplete="current-password"
          submitLabel={action === "disable" ? t("turnOff") : t("continue")}
          missing={t("passwordMissing")}
          pending={pending}
          error={error ? t(error) : undefined}
          onSubmit={(value) => void run(action, value)}
        >
          {cancel}
        </ValueForm>
      ) : action === "disable" ? (
        <div className="security-actions">
          <button className="btn btn--primary btn--sm" type="button" disabled={pending} onClick={() => void run("disable")}>
            {pending ? <Loader2 className="animate-spin" aria-hidden="true" strokeWidth={1.6} /> : null}
            {t("turnOff")}
          </button>
          {cancel}
        </div>
      ) : (
        <div className="security-actions">
          {enabled ? (
            <>
              <button className="btn btn--secondary btn--sm" type="button" disabled={pending} onClick={() => start("codes")}>
                {t("newCodes")}
              </button>
              <button className="btn btn--secondary btn--sm" type="button" disabled={pending} onClick={() => start("disable")}>
                {t("turnOff")}
              </button>
            </>
          ) : (
            <button className="btn btn--primary btn--sm" type="button" disabled={pending} onClick={() => start("enable")}>
              {pending ? <Loader2 className="animate-spin" aria-hidden="true" strokeWidth={1.6} /> : null}
              {t("turnOn")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Passkeys({ passkeys }: { passkeys: Passkey[] }) {
  const t = useTranslations("profile.security");
  const format = useFormatter();
  const router = useRouter();
  const [failure, setFailure] = useState<Failure | null>(null);
  const [nameError, setNameError] = useState(false);
  const [removing, setRemoving] = useState<Passkey | null>(null);
  const [pending, setPending] = useState(false);
  // A new key empties the add form.
  const [added, setAdded] = useState(0);

  async function register(name: string): Promise<Failure | null> {
    if (!window.PublicKeyCredential?.parseCreationOptionsFromJSON) return "unsupported";
    const options = await api<PublicKeyCredentialCreationOptionsJSON>("passkey/generate-register-options");
    if (!options.ok) return failureOf(options.code);
    let credential: PublicKeyCredential;
    try {
      const created = await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options.data) });
      if (!created) return "cancelled";
      credential = created as PublicKeyCredential;
    } catch {
      return "cancelled";
    }
    const saved = await api("passkey/verify-registration", { response: credential.toJSON(), name });
    return saved.ok ? null : failureOf(saved.code);
  }

  async function add(name: string) {
    setFailure(null);
    setNameError(name.length > 64);
    if (name.length > 64) return;
    setPending(true);
    const problem = await register(name);
    setFailure(problem);
    if (!problem) {
      setAdded((count) => count + 1);
      router.refresh();
    }
    setPending(false);
  }

  async function remove(passkey: Passkey) {
    setFailure(null);
    setPending(true);
    const result = await api("passkey/delete-passkey", { id: passkey.id });
    if (result.ok) router.refresh();
    else setFailure(failureOf(result.code));
    setRemoving(null);
    setPending(false);
  }

  return (
    <div className="security-block">
      <h3 className="h3">{t("passkeysTitle")}</h3>
      <Alert failure={failure} />
      <ValueForm
        key={added}
        id="security-passkey"
        label={t("passkeyName")}
        autoComplete="off"
        submitLabel={t("addPasskey")}
        missing={t("passkeyNameMissing")}
        pending={pending}
        error={nameError ? t("passkeyNameLong") : undefined}
        onSubmit={(value) => void add(value)}
      />
      {passkeys.length ? (
        <ul className="security-keys">
          {passkeys.map((passkey) => (
            <li key={passkey.id}>
              <KeyRound aria-hidden="true" strokeWidth={1.6} />
              <span>
                <strong>{passkey.name || t("unnamed")}</strong>
                <span className="help">{t("added", { date: format.dateTime(new Date(passkey.createdAt), { dateStyle: "medium" }) })}</span>
              </span>
              <button className="icon-btn" type="button" aria-label={t("remove")} title={t("remove")} disabled={pending} onClick={() => setRemoving(passkey)}>
                <Trash2 aria-hidden="true" strokeWidth={1.6} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{t("noPasskeys")}</p>
      )}
      <Modal open={!!removing} onClose={() => setRemoving(null)} title={t("removeTitle")}>
        <p>{t("removeBody", { name: removing?.name || t("unnamed") })}</p>
        <div className="security-actions">
          <button className="btn btn--primary btn--sm" type="button" disabled={pending} onClick={() => removing && void remove(removing)}>
            {pending ? <Loader2 className="animate-spin" aria-hidden="true" strokeWidth={1.6} /> : null}
            {t("remove")}
          </button>
          <button className="btn btn--secondary btn--sm" type="button" onClick={() => setRemoving(null)}>
            {t("cancel")}
          </button>
        </div>
      </Modal>
    </div>
  );
}

/** Two factor authentication and passkeys of the signed in account. */
export function AccountSecurity({ twoFactorEnabled, hasPassword, passkeys }: { twoFactorEnabled: boolean; hasPassword: boolean; passkeys: Passkey[] }) {
  const t = useTranslations("profile.security");
  return (
    <section className="security" aria-labelledby="security-title">
      <h2 className="h3" id="security-title">
        {t("title")}
      </h2>
      <p className="muted">{t("lead")}</p>
      <TwoFactor enabled={twoFactorEnabled} hasPassword={hasPassword} />
      <Passkeys passkeys={passkeys} />
    </section>
  );
}
