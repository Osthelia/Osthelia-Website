"use client";

import { Check, CircleAlert, CircleCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ChangeEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Building blocks shared by the public forms. Field errors are already translated. */

export function RequiredStar() {
  return (
    <span className="req" aria-hidden="true">
      *
    </span>
  );
}

export function FieldError({ id, children }: { id: string; children?: ReactNode }) {
  return children ? (
    <p className="error-msg" id={`${id}-msg`}>
      <CircleAlert aria-hidden="true" strokeWidth={1.6} />
      <span>{children}</span>
    </p>
  ) : null;
}

export function FormAlert({ children }: { children: ReactNode }) {
  return (
    <div className="form-alert" role="alert">
      <CircleAlert aria-hidden="true" strokeWidth={1.6} />
      <span>{children}</span>
    </div>
  );
}

type FieldProps = {
  id: string;
  name: string;
  label: string;
  placeholder: string;
  value: string;
  error?: string;
  /** Shows the red star, on by default. */
  required?: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
};

export function TextField({ id, label, error, valid, required = true, ...props }: FieldProps & { valid: boolean; autoComplete: string; inputMode?: "email" }) {
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
        {required ? <RequiredStar /> : null}
      </label>
      <div className="input-wrap">
        <input
          id={id}
          className={cn("input", error && "input--error", valid && "input--valid")}
          type="text"
          aria-invalid={!!error}
          aria-describedby={`${id}-msg`}
          {...props}
        />
        {valid ? (
          <span className="input-icon">
            <CircleCheck aria-hidden="true" strokeWidth={1.6} />
          </span>
        ) : null}
      </div>
      <FieldError id={id}>{error}</FieldError>
    </div>
  );
}

export function MessageField({ id, label, error, hint, max, value, required = true, ...props }: FieldProps & { hint: string; max: number }) {
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
        {required ? <RequiredStar /> : null}
      </label>
      <textarea
        id={id}
        className={cn("input input--area", error && "input--error")}
        value={value}
        maxLength={max}
        aria-invalid={!!error}
        aria-describedby={`${id}-msg ${id}-count`}
        {...props}
      />
      <div className="field-meta">
        {error ? <FieldError id={id}>{error}</FieldError> : <p className="help">{hint}</p>}
        <p className="help mono" id={`${id}-count`}>
          {value.length}/{max}
        </p>
      </div>
    </div>
  );
}

/** Invisible to people, bots fill it. */
export function Honeypot() {
  const t = useTranslations("contact.form");
  return (
    <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
      <label>
        {t("honeypot")}
        <input type="text" name="website" tabIndex={-1} autoComplete="off" />
      </label>
    </div>
  );
}

export function FormSuccess({ title, body, action, onAction }: { title: string; body: string; action: string; onAction: () => void }) {
  return (
    <div className="success" role="status">
      <span className="success-icon">
        <Check aria-hidden="true" strokeWidth={1.6} />
      </span>
      <h3 className="h3">{title}</h3>
      <p className="muted">{body}</p>
      <button className="btn btn--secondary" type="button" onClick={onAction}>
        {action}
      </button>
    </div>
  );
}
