import { ErrorCode } from "@osthelia/id-contract";
import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { call, isError } from "./api.ts";
import { IconButton, type IconName } from "./icons.tsx";

/** Only the latest GET request updates the view. */
export function useLoad<T>(path: string, query?: Record<string, string | number | undefined>) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const latest = useRef(0);
  const key = JSON.stringify([path, query]);
  const reload = useCallback(async () => {
    const request = ++latest.current;
    const result = await call<T>(path, { method: "GET", query });
    if (request !== latest.current) return;
    if (isError(result)) setError(result.error);
    else {
      setError(undefined);
      setData(result.data);
    }
  }, [key]);
  useEffect(() => {
    setData(undefined);
    setError(undefined);
    void reload();
  }, [reload]);
  return { data, error, reload };
}

export function Notice({ error, ok, code }: { error?: string; ok?: string; code?: string }) {
  if (code === ErrorCode.SESSION_NOT_FRESH)
    return (
      <p class="error" role="alert">
        Sign in again to make changes. <a href="/login">Go to the login page</a>, then come back to /admin and repeat the change.
      </p>
    );
  if (error)
    return (
      <p class="error" role="alert">
        {error}
      </p>
    );
  if (ok)
    return (
      <p class="ok" role="status">
        {ok}
      </p>
    );
  return null;
}

/** Runs an admin action and reports its outcome. */
export function useAction() {
  const [error, setError] = useState<string>();
  const [code, setCode] = useState<string>();
  const [ok, setOk] = useState<string>();
  const [busy, setBusy] = useState(false);
  const run = async <T,>(path: string, body: unknown, message: string, then?: (data: T) => void) => {
    setBusy(true);
    setError(undefined);
    setCode(undefined);
    setOk(undefined);
    const result = await call<T>(path, { body });
    setBusy(false);
    if (isError(result)) {
      setError(result.error);
      setCode(result.code);
      return false;
    }
    setOk(message);
    then?.(result.data);
    return true;
  };
  return { run, error, ok, busy, notice: <Notice error={error} ok={ok} code={code} /> };
}

export function ConfirmButton({
  label,
  onConfirm,
  danger = true,
  disabled,
  icon,
}: {
  label: string;
  onConfirm: () => void;
  danger?: boolean;
  disabled?: boolean;
  icon?: IconName;
}) {
  const [asked, setAsked] = useState(false);
  const confirm = () => {
    setAsked(false);
    onConfirm();
  };
  if (icon)
    return (
      <span class="confirm">
        <IconButton
          icon={asked ? "check" : icon}
          label={asked ? `Confirm: ${label.toLowerCase()}` : label}
          class={danger ? "danger" : "secondary"}
          disabled={disabled}
          onClick={asked ? confirm : () => setAsked(true)}
        />
        {asked && <IconButton icon="cancel" label="Cancel" class="secondary" onClick={() => setAsked(false)} />}
      </span>
    );
  if (!asked)
    return (
      <button type="button" class={danger ? "danger" : "secondary"} disabled={disabled} onClick={() => setAsked(true)}>
        {label}
      </button>
    );
  return (
    <span class="confirm">
      <button type="button" class="danger" onClick={confirm}>
        Confirm: {label.toLowerCase()}
      </button>
      <button type="button" class="secondary" onClick={() => setAsked(false)}>
        Cancel
      </button>
    </span>
  );
}

export function Field({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <label>
      <span>{label}</span>
      {children}
    </label>
  );
}

export const formValues = (event: Event) => {
  event.preventDefault();
  return new FormData(event.currentTarget as HTMLFormElement);
};

export const text = (data: FormData, name: string) => String(data.get(name) ?? "").trim();

/** A secret that the server only shows once. */
export function Secret({ label, value }: { label: string; value: string }) {
  return (
    <div class="secret" role="status">
      <strong>{label}</strong>
      <code>{value}</code>
      <span>Copy it now. It is not shown again.</span>
    </div>
  );
}

export const date = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "");
