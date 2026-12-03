"use client";

import { ArrowRight, Check, ChevronDown, CircleAlert, CircleCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ChangeEvent } from "react";
import { submitContact } from "@/actions/contact";
import { MESSAGE_MAX, SUBJECTS, validateContact, type ContactErrors, type ContactInput } from "@/lib/contact";
import { cn } from "@/lib/utils";

const EMPTY: ContactInput = { name: "", email: "", subject: "", message: "" };

type Status = "idle" | "sending" | "sent" | "failed";

export function ContactForm() {
  const t = useTranslations("contact.form");
  const [values, setValues] = useState<ContactInput>(EMPTY);
  const [tried, setTried] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [serverErrors, setServerErrors] = useState<ContactErrors>({});

  const errors: ContactErrors = tried ? { ...validateContact(values), ...serverErrors } : {};
  const errorCount = Object.keys(errors).length;

  const set = (key: keyof ContactInput) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const value = key === "message" ? event.target.value.slice(0, MESSAGE_MAX) : event.target.value;
    setValues((current) => ({ ...current, [key]: value }));
    setServerErrors({});
  };

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTried(true);
    if (Object.keys(validateContact(values)).length > 0) return;

    setStatus("sending");
    try {
      const result = await submitContact(new FormData(event.currentTarget));
      if (result.ok) {
        setStatus("sent");
        return;
      }
      setServerErrors(result.errors ?? {});
      setStatus(result.errors ? "idle" : "failed");
    } catch {
      setStatus("failed");
    }
  }

  function reset() {
    setValues(EMPTY);
    setTried(false);
    setServerErrors({});
    setStatus("idle");
  }

  if (status === "sent") {
    return (
      <div className="success" role="status">
        <span className="success-icon">
          <Check aria-hidden="true" strokeWidth={1.6} />
        </span>
        <h3 className="h3">{t("successTitle")}</h3>
        <p className="muted">{t("successBody")}</p>
        <button className="btn btn--secondary" type="button" onClick={reset}>
          {t("another")}
        </button>
      </div>
    );
  }

  const fieldClass = (key: keyof ContactInput, extra?: string) =>
    cn("input", extra, errors[key] && "input--error", tried && !errors[key] && (key === "name" || key === "email") && "input--valid");
  const valid = (key: keyof ContactInput) => tried && !errors[key];

  const fieldError = (field: keyof ContactInput) => {
    const key = errors[field];
    return key ? (
      <p className="error-msg" id={`f-${field}-msg`}>
        <CircleAlert aria-hidden="true" strokeWidth={1.6} />
        <span>{t(`errors.${key}`)}</span>
      </p>
    ) : null;
  };

  return (
    <form className="form" aria-labelledby="contact-title" onSubmit={onSubmit} noValidate>
      {tried && errorCount > 0 ? (
        <div className="form-alert" role="alert">
          <CircleAlert aria-hidden="true" strokeWidth={1.6} />
          <span>{t("errorSummary", { count: errorCount })}</span>
        </div>
      ) : null}
      {status === "failed" ? (
        <div className="form-alert" role="alert">
          <CircleAlert aria-hidden="true" strokeWidth={1.6} />
          <span>{t("sendFailed")}</span>
        </div>
      ) : null}

      <div className="form-row">
        <div className="field">
          <label className="label" htmlFor="f-name">
            {t("name")}
            <span className="req" aria-hidden="true">
              *
            </span>
          </label>
          <div className="input-wrap">
            <input
              id="f-name"
              className={fieldClass("name")}
              type="text"
              name="name"
              autoComplete="name"
              placeholder={t("namePlaceholder")}
              value={values.name}
              onChange={set("name")}
              aria-invalid={!!errors.name}
              aria-describedby="f-name-msg"
            />
            {valid("name") ? (
              <span className="input-icon">
                <CircleCheck aria-hidden="true" strokeWidth={1.6} />
              </span>
            ) : null}
          </div>
          {fieldError("name")}
        </div>
        <div className="field">
          <label className="label" htmlFor="f-email">
            {t("email")}
            <span className="req" aria-hidden="true">
              *
            </span>
          </label>
          <div className="input-wrap">
            <input
              id="f-email"
              className={fieldClass("email")}
              type="text"
              inputMode="email"
              name="email"
              autoComplete="email"
              placeholder={t("emailPlaceholder")}
              value={values.email}
              onChange={set("email")}
              aria-invalid={!!errors.email}
              aria-describedby="f-email-msg"
            />
            {valid("email") ? (
              <span className="input-icon">
                <CircleCheck aria-hidden="true" strokeWidth={1.6} />
              </span>
            ) : null}
          </div>
          {fieldError("email")}
        </div>
      </div>

      <div className="field">
        <label className="label" htmlFor="f-subject">
          {t("subject")}
          <span className="req" aria-hidden="true">
            *
          </span>
        </label>
        <div className="input-wrap">
          <select
            id="f-subject"
            className={fieldClass("subject", "input--select")}
            name="subject"
            value={values.subject}
            onChange={set("subject")}
            aria-invalid={!!errors.subject}
            aria-describedby="f-subject-msg"
          >
            <option value="">{t("subjectPlaceholder")}</option>
            {SUBJECTS.map((subject) => (
              <option key={subject} value={subject}>
                {t(`subjects.${subject}`)}
              </option>
            ))}
          </select>
          <span className="input-icon input-icon--muted">
            <ChevronDown aria-hidden="true" strokeWidth={1.6} />
          </span>
        </div>
        {fieldError("subject")}
      </div>

      <div className="field">
        <label className="label" htmlFor="f-message">
          {t("message")}
          <span className="req" aria-hidden="true">
            *
          </span>
        </label>
        <textarea
          id="f-message"
          className={fieldClass("message", "input--area")}
          name="message"
          placeholder={t("messagePlaceholder")}
          value={values.message}
          onChange={set("message")}
          aria-invalid={!!errors.message}
          aria-describedby="f-message-msg f-message-count"
        />
        <div className="field-meta">
          {errors.message ? fieldError("message") : <p className="help">{t("messageHint")}</p>}
          <p className="help mono" id="f-message-count">
            {values.message.length}/{MESSAGE_MAX}
          </p>
        </div>
      </div>

      {/* Honeypot: invisible to people, bots fill it. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          {t("honeypot")}
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <div className="form-foot">
        <p className="help">
          {t.rich("required", {
            star: (chunks) => <span className="req">{chunks}</span>,
          })}
        </p>
        <button className="btn btn--primary" type="submit" disabled={status === "sending"}>
          {status === "sending" ? t("sending") : t("submit")}
          <ArrowRight aria-hidden="true" strokeWidth={1.6} />
        </button>
      </div>
    </form>
  );
}
