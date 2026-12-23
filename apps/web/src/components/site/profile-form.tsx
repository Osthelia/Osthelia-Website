"use client";

import { Check, CircleCheck, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition, type FormEvent } from "react";
import { saveProfile } from "@/actions/profile";
import { BIO_MAX, SOCIALS_MAX, validateProfile, type ProfileErrors, type ProfileInput } from "@/lib/profile";
import { platformLabel, PROFILE_PLATFORMS, type ProfilePlatform } from "@/lib/team";
import { FormAlert, MessageField, TextField } from "./form-parts";

type Status = "idle" | "saved" | "failed" | "signedOut" | "tooManyLinks";

export function ProfileForm({ initial }: { initial: ProfileInput }) {
  const t = useTranslations("profile");
  const [values, setValues] = useState(initial);
  const [tried, setTried] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [serverErrors, setServerErrors] = useState<ProfileErrors>({});
  const [pending, startTransition] = useTransition();

  const errors: ProfileErrors = tried ? { ...validateProfile(values, initial).errors, ...serverErrors } : {};
  const message = (field: keyof ProfileErrors) => (errors[field] ? t(`errors.${errors[field]}`) : undefined);

  function update(next: ProfileInput) {
    setValues(next);
    setServerErrors({});
    setStatus("idle");
  }

  const setHandle = (platform: ProfilePlatform, handle: string) => update({ ...values, socials: { ...values.socials, [platform]: handle } });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTried(true);
    setStatus("idle");
    if (Object.keys(validateProfile(values, initial).errors).length > 0) return;

    startTransition(async () => {
      try {
        const result = await saveProfile(values);
        if (result.ok) return setStatus("saved");
        setServerErrors(result.errors ?? {});
        if (!result.errors) setStatus(result.reason);
      } catch {
        setStatus("failed");
      }
    });
  }

  return (
    <form className="form" onSubmit={onSubmit} noValidate>
      {Object.keys(errors).length > 0 ? <FormAlert>{t("errorSummary")}</FormAlert> : null}
      {status === "failed" ? <FormAlert>{t("failed")}</FormAlert> : null}
      {status === "tooManyLinks" ? <FormAlert>{t("tooManyLinks", { max: SOCIALS_MAX })}</FormAlert> : null}
      {status === "signedOut" ? (
        <FormAlert>
          {t.rich("signedOut", {
            link: (chunks) => <a href="/login#profile">{chunks}</a>,
          })}
        </FormAlert>
      ) : null}

      <MessageField
        id="profile-bio"
        name="bio"
        label={t("bio")}
        placeholder={t("bioPlaceholder")}
        hint={t("bioHint")}
        max={BIO_MAX}
        required={false}
        value={values.bio}
        error={message("bio")}
        onChange={(event) => update({ ...values, bio: event.target.value })}
      />

      <p className="help">{t("socialsHint")}</p>
      <div className="form-row">
        {PROFILE_PLATFORMS.map((platform) => (
          <TextField
            key={platform}
            id={`profile-${platform}`}
            name={platform}
            label={platformLabel(platform)}
            placeholder={t("handlePlaceholder")}
            autoComplete="off"
            required={false}
            valid={false}
            value={values.socials[platform]}
            error={message(platform)}
            onChange={(event) => setHandle(platform, event.target.value)}
          />
        ))}
      </div>

      <div className="form-foot">
        <p className="help" role="status">
          {status === "saved" ? (
            <span className="profile-saved">
              <CircleCheck aria-hidden="true" strokeWidth={1.6} />
              {t("saved")}
            </span>
          ) : null}
        </p>
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? t("saving") : t("save")}
          {pending ? <Loader2 className="animate-spin" aria-hidden="true" strokeWidth={1.6} /> : <Check aria-hidden="true" strokeWidth={1.6} />}
        </button>
      </div>
    </form>
  );
}
