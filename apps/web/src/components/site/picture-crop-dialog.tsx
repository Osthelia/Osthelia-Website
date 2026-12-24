"use client";

import { Check, Loader2, Maximize2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { useTranslations } from "next-intl";
import Cropper from "react-easy-crop";
import { useImageCrop } from "@osthelia/dashboard-ui/hooks/use-image-upload";
import { PICTURE_PRESET } from "@/lib/picture";
import { Modal } from "./modal";

type Props = { src: string; fileName: string; onCancel: () => void; onConfirm: (file: File) => void };

/** Crop frame with zoom, and a zoom out that adds a transparent margin. */
export function PictureCropDialog({ src, fileName, onCancel, onConfirm }: Props) {
  const t = useTranslations("profile.picture");
  const crop = useImageCrop({ src, fileName, preset: PICTURE_PRESET, onConfirm });

  return (
    <Modal open onClose={onCancel} title={t("cropTitle")}>
      <p className="support-lead">{t("cropDescription")}</p>

      <div className="crop-stage">
        {crop.ready ? <Cropper {...crop.cropperProps} cropShape="round" /> : null}
        {!crop.loaded ? <Loader2 className="crop-loading animate-spin" aria-hidden="true" /> : null}
      </div>

      <div className="crop-zoom">
        <button className="icon-btn" type="button" aria-label={t("zoomOut")} title={t("zoomOut")} disabled={crop.exporting} onClick={crop.zoomOut}>
          <ZoomOut aria-hidden="true" strokeWidth={1.6} />
        </button>
        <input
          type="range"
          className="crop-range"
          aria-label={t("zoom")}
          min={crop.slider.min}
          max={crop.slider.max}
          step={crop.slider.step}
          value={crop.slider.value}
          disabled={crop.exporting || !crop.loaded}
          onChange={(event) => crop.slider.onChange(Number(event.target.value))}
        />
        <button className="icon-btn" type="button" aria-label={t("zoomIn")} title={t("zoomIn")} disabled={crop.exporting} onClick={crop.zoomIn}>
          <ZoomIn aria-hidden="true" strokeWidth={1.6} />
        </button>
      </div>

      <div className="crop-actions">
        <button className="btn btn--secondary btn--sm" type="button" disabled={crop.exporting || !crop.loaded} onClick={crop.fitWhole}>
          <Maximize2 aria-hidden="true" strokeWidth={1.6} />
          {t("fit")}
        </button>
        <button className="btn btn--secondary btn--sm" type="button" disabled={crop.exporting} onClick={crop.reset}>
          <RotateCcw aria-hidden="true" strokeWidth={1.6} />
          {t("reset")}
        </button>
      </div>

      {crop.tooSmall || crop.failed ? (
        <p className="error-msg" role="alert">
          {t(crop.tooSmall ? "errors.tooSmall" : "errors.failed", { min: PICTURE_PRESET.minSide })}
        </p>
      ) : null}

      <div className="crop-actions crop-actions--end">
        <button className="btn btn--secondary" type="button" disabled={crop.exporting} onClick={onCancel}>
          {t("cancel")}
        </button>
        <button className="btn btn--primary" type="button" disabled={!crop.canConfirm} onClick={crop.confirm}>
          {t("apply")}
          {crop.exporting ? <Loader2 className="animate-spin" aria-hidden="true" strokeWidth={1.6} /> : <Check aria-hidden="true" strokeWidth={1.6} />}
        </button>
      </div>
    </Modal>
  );
}
