"use client";

import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ChangeEvent } from "react";
import { submitContact } from "@/actions/contact";
import { MESSAGE_MAX, SUBJECTS, validateContact, type ContactErrors, type ContactInput } from "@/lib/contact";
import { Select } from "@/components/ui/select";
import { FieldError, FormAlert, FormSuccess, Honeypot, MessageField, RequiredStar, TextField } from "./form-parts";

const EMPTY: ContactInput = { name: "", email: "", subject: "", message: "" };

type Status = "idle" | "sending" | "sent" | "failed" | "rateLimited";

export function ContactForm() {
  const t = useTranslations("contact.form");
  const [values, setValues] = useState<ContactInput>(EMPTY);
  const [tried, setTried] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [serverErrors, setServerErrors] = useState<ContactErrors>({});

  const errors: ContactErrors = tried ? { ...validateContact(values), ...serverErrors } : {};
  const errorCount = Object.keys(errors).length;

  const set = (key: keyof ContactInput) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { value } = event.target;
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
      setStatus(result.errors ? "idle" : result.rateLimited ? "rateLimited" : "failed");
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
    return <FormSuccess title={t("successTitle")} body={t("successBody")} action={t("another")} onAction={reset} />;
  }

  const message = (field: keyof ContactInput) => {
    const key = errors[field];
    return key ? t(`errors.${key}`) : undefined;
  };
  const valid = (key: keyof ContactInput) => tried && !errors[key];

  return (
    <form className="form" aria-labelledby="contact-title" onSubmit={onSubmit} noValidate>
      {tried && errorCount > 0 ? <FormAlert>{t("errorSummary", { count: errorCount })}</FormAlert> : null}
      {status === "failed" || status === "rateLimited" ? <FormAlert>{status === "rateLimited" ? t("rateLimited") : t("sendFailed")}</FormAlert> : null}

      <div className="form-row">
        <TextField
          id="f-name"
          name="name"
          label={t("name")}
          placeholder={t("namePlaceholder")}
          autoComplete="name"
          value={values.name}
          error={message("name")}
          valid={valid("name")}
          onChange={set("name")}
        />
        <TextField
          id="f-email"
          name="email"
          label={t("email")}
          placeholder={t("emailPlaceholder")}
          autoComplete="email"
          inputMode="email"
          value={values.email}
          error={message("email")}
          valid={valid("email")}
          onChange={set("email")}
        />
      </div>

      <div className="field">
        <label className="label" htmlFor="f-subject">
          {t("subject")}
          <RequiredStar />
        </label>
        <Select
          id="f-subject"
          name="subject"
          value={values.subject}
          options={SUBJECTS.map((subject) => ({ value: subject, label: t(`subjects.${subject}`) }))}
          placeholder={t("subjectPlaceholder")}
          invalid={!!errors.subject}
          describedBy="f-subject-msg"
          onChange={(value) => {
            setValues((current) => ({ ...current, subject: value }));
            setServerErrors({});
          }}
        />
        <FieldError id="f-subject">{message("subject")}</FieldError>
      </div>

      <MessageField
        id="f-message"
        name="message"
        label={t("message")}
        placeholder={t("messagePlaceholder")}
        hint={t("messageHint")}
        max={MESSAGE_MAX}
        value={values.message}
        error={message("message")}
        onChange={set("message")}
      />

      <Honeypot />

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
