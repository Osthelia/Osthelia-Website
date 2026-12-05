"use client";

import { Check, ChevronDown, Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { localeInfo, routing } from "@/i18n/routing";
import { LocaleFlag } from "@/components/ui/locale-flag";

/** The search field only appears once the list is long enough to need it. */
const SEARCH_FROM = 7;

function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function LocaleSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const t = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const searchable = routing.locales.length >= SEARCH_FROM;
  const current = localeInfo(locale);

  const options = useMemo(() => {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    return routing.locales.filter((code) => {
      const info = localeInfo(code);
      const haystack = normalize(`${info.name} ${info.code} ${code}`);
      return words.every((word) => haystack.includes(word));
    });
  }, [query]);

  function close(restoreFocus = false) {
    setOpen(false);
    setQuery("");
    if (restoreFocus) triggerRef.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) close();
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  // Moves focus into the menu: the search when there is one, the current language otherwise.
  useEffect(() => {
    if (!open) return;
    const target = searchable
      ? rootRef.current?.querySelector<HTMLElement>("input")
      : (listRef.current?.querySelector<HTMLElement>("[aria-current='true']") ?? listRef.current?.querySelector<HTMLElement>("a"));
    target?.focus();
  }, [open, searchable]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>("a") ?? []);
    if (items.length === 0) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    items[(index + step + items.length) % items.length]?.focus();
  }

  if (routing.locales.length < 2) return null;

  return (
    <div className="locale-switcher" ref={rootRef} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className="locale-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`${t("language")}: ${current.name}`}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <LocaleFlag locale={locale} />
        <span className="locale-code">{current.code}</span>
        <ChevronDown className="locale-chevron" aria-hidden="true" strokeWidth={1.6} />
      </button>
      {open ? (
        <div className="locale-menu">
          {searchable ? (
            <label className="locale-search">
              <Search aria-hidden="true" strokeWidth={1.6} />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("languageSearch")}
                aria-label={t("languageSearch")}
                autoComplete="off"
              />
            </label>
          ) : null}
          <ul id={listId} ref={listRef} className="locale-list" aria-label={t("language")}>
            {options.map((code) => {
              const info = localeInfo(code);
              const active = code === locale;
              return (
                <li key={code}>
                  <Link
                    href={pathname}
                    locale={code}
                    lang={code}
                    hrefLang={code}
                    className="locale-option"
                    aria-current={active ? "true" : undefined}
                    onClick={() => close()}
                  >
                    <LocaleFlag locale={code} />
                    <span className="locale-name">{info.name}</span>
                    <span className="locale-option-code">{info.code}</span>
                    {active ? <Check className="locale-check" aria-hidden="true" strokeWidth={1.8} /> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
          {options.length === 0 ? <p className="locale-empty">{t("languageEmpty")}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
