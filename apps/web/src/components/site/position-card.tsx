"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { Markdown } from "@/components/site/markdown";
import { Button, ButtonLink } from "@/components/ui/button";

type Props = { title: string; description: string; applyHref: string };

/** Position card: the description is clamped, and a modal shows it in full when it does not fit. */
export function PositionCard({ title, description, applyHref }: Props) {
  const t = useTranslations("recruitment.positions");
  const titleId = useId();
  const textRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [truncated, setTruncated] = useState(false);

  // The clamp depends on the card width, so it is measured again on resize.
  useEffect(() => {
    const element = textRef.current;
    if (!element) return;
    const measure = () => setTruncated(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [description]);

  const close = () => dialogRef.current?.close();

  return (
    <article className="card team-card">
      <h4 className="h3">{title}</h4>
      <div ref={textRef} className="team-bio position-desc">
        <Markdown>{description}</Markdown>
      </div>
      <div className="cta-row">
        {truncated ? (
          <Button variant="secondary" small aria-haspopup="dialog" onClick={() => dialogRef.current?.showModal()}>
            {t("readMore")}
          </Button>
        ) : null}
        <ButtonLink href={applyHref} variant="primary" small>
          {t("apply")}
        </ButtonLink>
      </div>

      <dialog
        ref={dialogRef}
        className="support-dialog position-dialog"
        aria-labelledby={titleId}
        // A click on the backdrop targets the dialog element itself, not its content.
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <div className="support-panel">
          <button className="icon-btn support-close" type="button" aria-label={t("close")} onClick={close}>
            <X aria-hidden="true" strokeWidth={1.6} />
          </button>
          <h3 id={titleId} className="h3">
            {title}
          </h3>
          <div className="team-bio position-full">
            <Markdown>{description}</Markdown>
          </div>
          <div className="cta-row">
            <ButtonLink href={applyHref} variant="primary" small onClick={close}>
              {t("apply")}
            </ButtonLink>
          </div>
        </div>
      </dialog>
    </article>
  );
}
