"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, type ReactNode } from "react";

type Props = { open: boolean; onClose: () => void; title: string; children: ReactNode };

/** Public site dialog, closed by its button, Escape or a click on the backdrop. */
export function Modal({ open, onClose, title, children }: Props) {
  const t = useTranslations("recruitment.positions");
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="support-dialog position-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      // A click on the backdrop targets the dialog element itself, not its content.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="support-panel">
        <button className="icon-btn support-close" type="button" aria-label={t("close")} onClick={onClose}>
          <X aria-hidden="true" strokeWidth={1.6} />
        </button>
        <h2 id={titleId} className="h3">
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}
