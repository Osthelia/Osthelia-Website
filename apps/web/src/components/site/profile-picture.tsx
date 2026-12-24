"use client";

import { Loader2, Trash2, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useImagePickerState } from "@osthelia/dashboard-ui/hooks/use-image-upload";
import { useRouter } from "@/i18n/navigation";
import { PICTURE_PRESET, removePicture, uploadPicture, type PictureError } from "@/lib/picture";
import { Avatar } from "./avatar";
import { FormAlert } from "./form-parts";
import { PictureCropDialog } from "./picture-crop-dialog";

/** The picture of the Osthelia account: saved as soon as it is cropped. */
export function ProfilePicture({ name, src }: { name: string; src: string | null }) {
  const t = useTranslations("profile.picture");
  const router = useRouter();
  const [error, setError] = useState<PictureError | null>(null);
  const [pending, startTransition] = useTransition();
  const [removing, setRemoving] = useState(false);

  function save(action: () => Promise<PictureError | null>) {
    setError(null);
    setRemoving(action === removePicture);
    startTransition(async () => {
      const failed = await action().catch(() => "failed" as const);
      if (failed) setError(failed);
      else router.refresh();
    });
  }

  const picker = useImagePickerState({ preset: PICTURE_PRESET, onPick: (file) => save(() => uploadPicture(file)) });
  const busy = pending || picker.checking;
  const sending = busy && !removing;
  const message = picker.error ? t(`errors.${picker.error}`, { min: PICTURE_PRESET.minSide, max: PICTURE_PRESET.maxMb }) : error && t(`errors.${error}`);

  return (
    <div className="profile-picture">
      {/* Keyed, so a new picture forgets a previous load failure. */}
      <Avatar key={src} name={name} src={src} />
      <div className="crop-actions">
        <button className="btn btn--secondary btn--sm" type="button" disabled={busy} onClick={picker.openFilePicker}>
          {sending ? <Loader2 className="animate-spin" aria-hidden="true" strokeWidth={1.6} /> : <Upload aria-hidden="true" strokeWidth={1.6} />}
          {sending ? t("sending") : t("change")}
        </button>
        {src ? (
          <button className="btn btn--secondary btn--sm" type="button" disabled={busy} onClick={() => save(removePicture)}>
            {pending && removing ? (
              <Loader2 className="animate-spin" aria-hidden="true" strokeWidth={1.6} />
            ) : (
              <Trash2 aria-hidden="true" strokeWidth={1.6} />
            )}
            {t("remove")}
          </button>
        ) : null}
      </div>
      {message ? <FormAlert>{message}</FormAlert> : null}
      <input {...picker.inputProps} />
      {picker.crop ? <PictureCropDialog {...picker.crop} /> : null}
    </div>
  );
}
