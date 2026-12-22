"use client";

import type { OstheliaError } from "@osthelia/auth/react";
import { type ReactNode, useId } from "react";

/** Error codes go to the site for translation; the example shows them as they are. */
export function ErrorMessage({ error }: { error: OstheliaError | null }) {
  if (!error) return null;
  return <p role="alert">{error.code ?? error.statusText}</p>;
}

export function Field({
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
  required,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete?: string;
  required?: boolean;
}) {
  const id = useId();
  return (
    <p>
      <label htmlFor={id}>{label}</label>{" "}
      <input id={id} type={type} value={value} autoComplete={autoComplete} required={required} onChange={(event) => onChange(event.target.value)} />
    </p>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}
