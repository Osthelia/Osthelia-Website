"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { IdentityFailure, IdentityResult } from "@/actions/identity";

/** Runs a one click identity action: pending state, success message, refusal kept for `IdentityAlert`. */
export function useIdentityAction() {
  const [failure, setFailure] = useState<IdentityFailure | null>(null);
  const [pending, startTransition] = useTransition();

  function run<T>(action: () => Promise<IdentityResult<T>>, message: string, then?: (data: T | undefined) => void) {
    setFailure(null);
    startTransition(async () => {
      const result = await action().catch((): IdentityFailure => ({ ok: false, reason: "failed" }));
      if (!result.ok) return setFailure(result);
      toast.success(message);
      then?.(result.data);
    });
  }

  return { run, pending, failure };
}
