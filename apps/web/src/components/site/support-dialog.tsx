"use client";

import { ArrowUpRight, Heart, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { HELLOASSO_URL, ASSO_CONNECT_URL } from "@/lib/site";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { key: "helloasso", href: HELLOASSO_URL },
  { key: "assoconnect", href: ASSO_CONNECT_URL },
] as const;

const SupportContext = createContext<{ open: () => void } | null>(null);

/** Opens the support dialog from anywhere under the provider. */
export function SupportProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => setIsOpen(true), []);
  const value = useMemo(() => ({ open }), [open]);

  return (
    <SupportContext.Provider value={value}>
      {children}
      <SupportDialog open={isOpen} onClose={() => setIsOpen(false)} />
    </SupportContext.Provider>
  );
}

export function SupportButton(props: Omit<ComponentProps<typeof Button>, "onClick">) {
  const context = useContext(SupportContext);
  return <Button {...props} aria-haspopup="dialog" onClick={context?.open} />;
}

function SupportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("support");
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
      className="support-dialog"
      aria-labelledby="support-title"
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
        <span className="value-icon value-icon--rose">
          <Heart aria-hidden="true" strokeWidth={1.6} />
        </span>
        <h2 id="support-title" className="h3">
          {t("title")}
        </h2>
        <p className="support-lead">{t("lead")}</p>
        <ul className="support-options">
          {OPTIONS.map(({ key, href }) => (
            <li key={key}>
              {href ? (
                <a className="support-option" href={href} target="_blank" rel="noopener noreferrer" onClick={onClose}>
                  <OptionBody
                    name={t(`${key}.name`)}
                    body={t(`${key}.body`)}
                    fee={t(`${key}.fee`)}
                    icon={<ArrowUpRight aria-hidden="true" strokeWidth={1.6} />}
                  />
                </a>
              ) : (
                <div className={cn("support-option", "is-disabled")} aria-disabled="true">
                  <OptionBody name={t(`${key}.name`)} body={t(`${key}.body`)} fee={t(`${key}.fee`)} icon={<span className="tag">{t("unavailable")}</span>} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
}

function OptionBody({ name, body, fee, icon }: { name: string; body: string; fee: string; icon: React.ReactNode }) {
  return (
    <>
      <span className="support-option-text">
        <strong>{name}</strong>
        <span>{body}</span>
        <span className="support-fee">{fee}</span>
      </span>
      {icon}
    </>
  );
}
