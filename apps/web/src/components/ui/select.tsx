"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

type Option = { value: string; label: string };

type Props = {
  id: string;
  /** Submitted with the form, like a native select. */
  name: string;
  value: string;
  options: Option[];
  placeholder: string;
  invalid?: boolean;
  describedBy?: string;
  onChange: (value: string) => void;
};

/** Styled listbox replacing the native select, with keyboard support. */
export function Select({ id, name, value, options, placeholder, invalid, describedBy, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function show() {
    setActive(
      Math.max(
        0,
        options.findIndex((option) => option.value === value),
      ),
    );
    setOpen(true);
  }

  function choose(index: number) {
    const option = options[index];
    if (option) onChange(option.value);
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return show();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => (current + step + options.length) % options.length);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (open) choose(active);
      else show();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div className="select" ref={rootRef} onKeyDown={onKeyDown}>
      <input type="hidden" name={name} value={value} />
      <button
        id={id}
        type="button"
        className={cn("input input--select select-trigger", invalid && "input--error", !selected && "select-placeholder")}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        onClick={() => (open ? setOpen(false) : show())}
      >
        <span>{selected?.label ?? placeholder}</span>
      </button>
      <span className="input-icon input-icon--muted">
        <ChevronDown className="select-chevron" aria-hidden="true" strokeWidth={1.6} data-open={open} />
      </span>
      {open ? (
        <ul id={listId} className="select-menu" role="listbox">
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={option.value === value}
              data-active={index === active}
              className="select-option"
              onPointerEnter={() => setActive(index)}
              onClick={() => choose(index)}
            >
              <span>{option.label}</span>
              {option.value === value ? <Check aria-hidden="true" strokeWidth={1.8} /> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
