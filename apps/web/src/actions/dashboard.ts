"use server";

import { revalidatePath } from "next/cache";
import { createFinanceEntry, createSponsor, deleteFinanceEntry, deleteSponsor, isUniqueViolation, updateFinanceEntry, updateSponsor } from "@/db/mutations";
import { isDashboardEnabled } from "@/lib/dashboard/access";
import { str, validateFinanceEntry, validateSponsor, type FieldErrors, type FinanceInput, type SponsorInput } from "@/lib/dashboard/validation";

export type ActionResult = { ok: true } | { ok: false; reason: "disabled" | "notFound" | "failed"; errors?: FieldErrors };

const disabled: ActionResult = { ok: false, reason: "disabled" };

function done(): ActionResult {
  // Layout level, so the overview figures refresh too.
  revalidatePath("/dashboard", "layout");
  return { ok: true };
}

/** Runs a write, turning a missing row, a duplicate slug or a database failure into a precise result. */
async function guarded(write: () => Promise<boolean | void>, duplicateKey?: string): Promise<ActionResult> {
  try {
    const found = await write();
    if (found === false) return { ok: false, reason: "notFound" };
    return done();
  } catch (error) {
    if (duplicateKey && isUniqueViolation(error)) return { ok: false, reason: "failed", errors: { [duplicateKey]: "duplicate" } };
    console.error("[dashboard] write failed", error);
    return { ok: false, reason: "failed" };
  }
}

// Sponsors

export async function saveSponsor(slug: string | null, input: Partial<SponsorInput>): Promise<ActionResult> {
  if (!isDashboardEnabled()) return disabled;
  const result = validateSponsor(input);
  if (!result.ok) return { ok: false, reason: "failed", errors: result.errors };
  return slug ? guarded(() => updateSponsor(str(slug), result.value)) : guarded(() => createSponsor(result.value), "name");
}

export async function removeSponsor(slug: string): Promise<ActionResult> {
  if (!isDashboardEnabled()) return disabled;
  return guarded(() => deleteSponsor(str(slug)));
}

// Finance entries

export async function saveFinanceEntry(id: string | null, input: Partial<FinanceInput>): Promise<ActionResult> {
  if (!isDashboardEnabled()) return disabled;
  const result = validateFinanceEntry(input);
  if (!result.ok) return { ok: false, reason: "failed", errors: result.errors };
  return id ? guarded(() => updateFinanceEntry(str(id), result.value)) : guarded(() => createFinanceEntry(result.value));
}

export async function removeFinanceEntry(id: string): Promise<ActionResult> {
  if (!isDashboardEnabled()) return disabled;
  return guarded(() => deleteFinanceEntry(str(id)));
}
