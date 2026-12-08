"use client";

import { Mail, MessageCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Markdown } from "@/components/site/markdown";
import { Button, ButtonLink } from "@/components/ui/button";
import { SOCIALS } from "@/lib/site";
import { useApply } from "./application";
import { Modal } from "./modal";

type Props = { id: string; title: string; description: string };

/** Position card: the description is clamped, and a modal shows it in full with the ways to apply. */
export function PositionCard({ id, title, description }: Props) {
  const t = useTranslations("recruitment.positions");
  const apply = useApply();
  const textRef = useRef<HTMLDivElement>(null);
  const [truncated, setTruncated] = useState(false);
  const [open, setOpen] = useState(false);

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

  const close = () => setOpen(false);

  return (
    <article className="card team-card">
      <h4 className="h3">{title}</h4>
      <div ref={textRef} className="team-bio position-desc">
        <Markdown>{description}</Markdown>
      </div>
      <div className="cta-row">
        {truncated ? (
          <Button variant="secondary" small aria-haspopup="dialog" onClick={() => setOpen(true)}>
            {t("readMore")}
          </Button>
        ) : null}
        <Button small aria-haspopup="dialog" onClick={() => setOpen(true)}>
          {t("apply")}
        </Button>
      </div>

      <Modal open={open} onClose={close} title={title}>
        <div className="team-bio position-full">
          <Markdown>{description}</Markdown>
        </div>
        <div className="cta-row mt-6">
          <Button
            small
            aria-haspopup="dialog"
            onClick={() => {
              close();
              apply(id);
            }}
          >
            <Mail aria-hidden="true" strokeWidth={1.6} />
            {t("applyMail")}
          </Button>
          <ButtonLink href={SOCIALS.discord} variant="secondary" small onClick={close}>
            <MessageCircle aria-hidden="true" strokeWidth={1.6} />
            {t("applyDiscord")}
          </ButtonLink>
        </div>
      </Modal>
    </article>
  );
}
