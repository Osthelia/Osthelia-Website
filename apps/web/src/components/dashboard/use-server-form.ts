"use client";

import { useState, useTransition, type FormEvent } from "react";
import type { ActionResult } from "@/actions/dashboard";
import type { FieldErrors } from "@/lib/dashboard/validation";

type Options<V, R extends ActionResult> = {
  initial: V;
  /** Same validator as the server, for instant feedback. The server stays the source of truth. */
  validate: (values: V) => FieldErrors;
  submit: (values: V) => Promise<R>;
  onSuccess: (result: R) => void;
};

/** Controlled form state: client validation, server action call, precise per field errors from both. */
export function useServerForm<V extends object, R extends ActionResult = ActionResult>({ initial, validate, submit, onSuccess }: Options<V, R>) {
  const [values, setValues] = useState<V>(initial);
  const [tried, setTried] = useState(false);
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<Extract<ActionResult, { ok: false }>["reason"] | null>(null);
  const [rejected, setRejected] = useState<R | null>(null);
  const [pending, startTransition] = useTransition();

  const errors: FieldErrors = tried ? { ...validate(values), ...serverErrors } : {};

  function set<K extends keyof V>(key: K, value: V[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    setServerErrors((current) => {
      if (!(key in current)) return current;
      const { [key as string]: _removed, ...rest } = current;
      return rest;
    });
  }

  function reset(next: V = initial) {
    setValues(next);
    setTried(false);
    setServerErrors({});
    setFailure(null);
    setRejected(null);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTried(true);
    setFailure(null);
    setRejected(null);
    if (Object.keys(validate(values)).length > 0) return;

    startTransition(async () => {
      try {
        const result = await submit(values);
        if (result.ok) {
          onSuccess(result);
          return;
        }
        setRejected(result);
        setServerErrors(result.errors ?? {});
        setFailure(result.errors ? null : result.reason);
      } catch {
        setFailure("failed");
      }
    });
  }

  return { values, set, errors, pending, failure, rejected, reset, handleSubmit };
}
