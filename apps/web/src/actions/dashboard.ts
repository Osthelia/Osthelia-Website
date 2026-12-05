"use server";

import { revalidatePath } from "next/cache";
import {
  createFinanceEntry,
  createPosition,
  createSponsor,
  deleteFinanceEntry,
  deletePosition,
  deleteSponsor,
  isUniqueViolation,
  updateFinanceEntry,
  updatePosition,
  updateSponsor,
} from "@/db/mutations";
import { isDashboardEnabled } from "@/lib/dashboard/access";
import {
  str,
  validateFinanceEntry,
  validatePosition,
  validateSponsor,
  type FieldErrors,
  type FinanceInput,
  type PositionInput,
  type SponsorInput,
} from "@/lib/dashboard/validation";

export type ActionResult = { ok: true } | { ok: false; reason: "disabled" | "notFound" | "failed"; errors?: FieldErrors };

/** Every exported action goes through here, so none can forget the access check. */
async function dashboardAction(run: () => Promise<ActionResult>): Promise<ActionResult> {
  if (!isDashboardEnabled()) return { ok: false, reason: "disabled" };
  return run();
}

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
  return dashboardAction(async () => {
    const result = validateSponsor(input);
    if (!result.ok) return { ok: false, reason: "failed", errors: result.errors };
    return slug ? guarded(() => updateSponsor(str(slug), result.value)) : guarded(() => createSponsor(result.value), "name");
  });
}

export async function removeSponsor(slug: string): Promise<ActionResult> {
  return dashboardAction(() => guarded(() => deleteSponsor(str(slug))));
}

// Positions

export async function savePosition(id: string | null, input: Partial<PositionInput>): Promise<ActionResult> {
  return dashboardAction(async () => {
    const result = validatePosition(input);
    if (!result.ok) return { ok: false, reason: "failed", errors: result.errors };
    return id ? guarded(() => updatePosition(str(id), result.value)) : guarded(() => createPosition(result.value));
  });
}

export async function removePosition(id: string): Promise<ActionResult> {
  return dashboardAction(() => guarded(() => deletePosition(str(id))));
}

// Finance entries

export async function saveFinanceEntry(id: string | null, input: Partial<FinanceInput>): Promise<ActionResult> {
  return dashboardAction(async () => {
    const result = validateFinanceEntry(input);
    if (!result.ok) return { ok: false, reason: "failed", errors: result.errors };
    return id ? guarded(() => updateFinanceEntry(str(id), result.value)) : guarded(() => createFinanceEntry(result.value));
  });
}

export async function removeFinanceEntry(id: string): Promise<ActionResult> {
  return dashboardAction(() => guarded(() => deleteFinanceEntry(str(id))));
}
