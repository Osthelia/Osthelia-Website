"use client";

import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { createContext, useContext, useState, type ChangeEvent, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { submitApplication } from "@/actions/application";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { APPLICATION_MESSAGE_MAX, SPONTANEOUS, validateApplication, type ApplicationErrors, type ApplicationInput } from "@/lib/application";
import { EMAILS } from "@/lib/site";
import { FieldError, FormAlert, FormSuccess, Honeypot, MessageField, RequiredStar, TextField } from "./form-parts";
import { Modal } from "./modal";

type Position = { id: string; title: string };
type Status = "idle" | "sending" | "sent" | "failed" | "rateLimited";

const ApplicationContext = createContext<((position: string) => void) | null>(null);

export function useApply() {
  const apply = useContext(ApplicationContext);
  if (!apply) throw new Error("useApply needs an ApplicationProvider");
  return apply;
}

/** Holds the application dialog, opened from anywhere under it. The draft is kept when the dialog is closed. */
export function ApplicationProvider({ positions, children }: { positions: Position[]; children: ReactNode }) {
  const t = useTranslations("recruitment.form");
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(SPONTANEOUS);

  const apply = (next: string) => {
    setPosition(next);
    setOpen(true);
  };

  return (
    <ApplicationContext.Provider value={apply}>
      {children}
      <Modal open={open} onClose={() => setOpen(false)} title={t("title")}>
        <ApplicationForm positions={positions} position={position} onPositionChange={setPosition} onDone={() => setOpen(false)} />
      </Modal>
    </ApplicationContext.Provider>
  );
}

export function ApplyButton(props: Omit<ComponentProps<typeof Button>, "onClick">) {
  const apply = useApply();
  return <Button {...props} aria-haspopup="dialog" onClick={() => apply(SPONTANEOUS)} />;
}

type FormProps = { positions: Position[]; position: string; onPositionChange: (position: string) => void; onDone: () => void };

const EMPTY = { name: "", email: "", message: "" };

function ApplicationForm({ positions, position, onPositionChange, onDone }: FormProps) {
  const t = useTranslations("recruitment.form");
  const common = useTranslations("contact.form");
  const [draft, setDraft] = useState(EMPTY);
  const [tried, setTried] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [serverErrors, setServerErrors] = useState<ApplicationErrors>({});

  const values: ApplicationInput = { ...draft, position };
  const positionIds = positions.map((item) => item.id);
  const errors: ApplicationErrors = tried ? { ...validateApplication(values, positionIds), ...serverErrors } : {};
  const errorCount = Object.keys(errors).length;

  const set = (key: keyof typeof EMPTY) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { value } = event.target;
    setDraft((current) => ({ ...current, [key]: value }));
    setServerErrors({});
  };

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTried(true);
    if (Object.keys(validateApplication(values, positionIds)).length > 0) return;

    setStatus("sending");
    try {
      const result = await submitApplication(new FormData(event.currentTarget));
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

  function done() {
    setDraft(EMPTY);
    setTried(false);
    setServerErrors({});
    setStatus("idle");
    onDone();
  }

  if (status === "sent") {
    return <FormSuccess title={t("successTitle")} body={t("successBody")} action={t("done")} onAction={done} />;
  }

  const message = (field: "name" | "email" | "message") => {
    const key = errors[field];
    return key ? common(`errors.${key}`) : undefined;
  };
  // The shared "too long" text states the shorter contact limit.
  const messageError = errors.message === "messageTooLong" ? t("errors.messageTooLong", { max: APPLICATION_MESSAGE_MAX }) : message("message");

  return (
    <form className="form mt-6" onSubmit={onSubmit} noValidate>
      {tried && errorCount > 0 ? <FormAlert>{common("errorSummary", { count: errorCount })}</FormAlert> : null}
      {status === "rateLimited" ? <FormAlert>{common("rateLimited")}</FormAlert> : null}
      {status === "failed" ? <FormAlert>{t("sendFailed", { email: EMAILS.applicationError })}</FormAlert> : null}

      <div className="form-row">
        <TextField
          id="a-name"
          name="name"
          label={common("name")}
          placeholder={common("namePlaceholder")}
          autoComplete="name"
          value={draft.name}
          error={message("name")}
          valid={tried && !errors.name}
          onChange={set("name")}
        />
        <TextField
          id="a-email"
          name="email"
          label={common("email")}
          placeholder={common("emailPlaceholder")}
          autoComplete="email"
          inputMode="email"
          value={draft.email}
          error={message("email")}
          valid={tried && !errors.email}
          onChange={set("email")}
        />
      </div>

      <div className="field">
        <label className="label" htmlFor="a-position">
          {t("position")}
          <RequiredStar />
        </label>
        <Select
          id="a-position"
          name="position"
          value={position}
          options={[{ value: SPONTANEOUS, label: t("spontaneous") }, ...positions.map((item) => ({ value: item.id, label: item.title }))]}
          placeholder={t("position")}
          invalid={!!errors.position}
          describedBy="a-position-msg"
          onChange={(value) => {
            onPositionChange(value);
            setServerErrors({});
          }}
        />
        <FieldError id="a-position">{errors.position ? t("errors.position") : undefined}</FieldError>
      </div>

      <MessageField
        id="a-message"
        name="message"
        label={t("message")}
        placeholder={t("messagePlaceholder")}
        hint={common("messageHint")}
        max={APPLICATION_MESSAGE_MAX}
        value={draft.message}
        error={messageError}
        onChange={set("message")}
      />

      <Honeypot />

      <div className="form-foot">
        <p className="help">{common.rich("required", { star: (chunks) => <span className="req">{chunks}</span> })}</p>
        <button className="btn btn--primary" type="submit" disabled={status === "sending"}>
          {status === "sending" ? common("sending") : t("submit")}
          <ArrowRight aria-hidden="true" strokeWidth={1.6} />
        </button>
      </div>
    </form>
  );
}
