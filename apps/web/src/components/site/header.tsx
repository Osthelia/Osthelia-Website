"use client";

import { ArrowRight, Heart, LogIn, Menu, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { Brand } from "./brand";
import { LocaleSwitcher } from "./locale-switcher";
import { SupportButton } from "./support-dialog";

const NAV = [
  { href: "/#projets", key: "projects" },
  { href: "/news", key: "news" },
  { href: "/team", key: "team" },
  { href: "/transparency", key: "transparency" },
  { href: "/recruitment", key: "recruitment" },
] as const;

export function Header({ showLogin }: { showLogin: boolean }) {
  const t = useTranslations("common");
  const nav = useTranslations("nav");
  const [open, setOpen] = useState(false);

  return (
    <header className="site-header">
      <div className="container header-inner">
        <Brand />
        <nav className="nav-desktop" aria-label={t("mainNav")}>
          {NAV.map((item) => (
            <Link key={item.key} className="nav-link" href={item.href}>
              {nav(item.key)}
            </Link>
          ))}
        </nav>
        <div className="header-actions">
          <LocaleSwitcher />
          <SupportButton small>
            <Heart aria-hidden="true" strokeWidth={1.6} />
            <span className="hide-xs">{t("support")}</span>
            <span className="show-xs">{t("supportShort")}</span>
          </SupportButton>
          {showLogin ? (
            // The profile page sends signed out visitors to the sign in page.
            <Link className="icon-btn" href="/profile" aria-label={t("login")} title={t("login")}>
              <LogIn aria-hidden="true" strokeWidth={1.6} />
            </Link>
          ) : null}
          <button
            className="icon-btn nav-burger"
            type="button"
            aria-label={open ? t("closeMenu") : t("openMenu")}
            aria-expanded={open}
            aria-controls="menu-mobile"
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X aria-hidden="true" strokeWidth={1.6} /> : <Menu aria-hidden="true" strokeWidth={1.6} />}
          </button>
        </div>
      </div>
      {open ? (
        <nav id="menu-mobile" className="nav-mobile" aria-label={t("mobileNav")}>
          <div className="container">
            {NAV.map((item) => (
              <Link key={item.key} href={item.href} onClick={() => setOpen(false)}>
                {nav(item.key)}
                <ArrowRight aria-hidden="true" strokeWidth={1.6} />
              </Link>
            ))}
          </div>
        </nav>
      ) : null}
    </header>
  );
}
