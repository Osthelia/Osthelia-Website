"use server";

import { revalidatePath } from "next/cache";
import {
  createFinanceEntry,
  createParty,
  createPosition,
  createSponsor,
  deleteFinanceEntry,
  deleteParty,
  deletePosition,
  deleteSponsor,
  isForeignKeyViolation,
  isUniqueViolation,
  violatedConstraint,
  updateFinanceEntry,
  updateParty,
  updatePosition,
  updateSponsor,
  type ReceiptRecord,
} from "@/db/mutations";
import { getFinanceEntry, getParty } from "@/db/queries";
import { receiptFolderName } from "@/lib/finance";
import { isDashboardEnabled } from "@/lib/dashboard/access";
import { checkUpload, extensionFor, ORIGINAL_MIMES, PUBLIC_MIMES, sha256, type CheckedFile } from "@/lib/receipts/files";
import { reportError } from "@/lib/monitoring/report-error";
import { deleteReceiptFile, isStorageAvailable, storeReceiptFile } from "@/lib/receipts/storage";
import {
  slugify,
  str,
  validateFinanceEntry,
  validateParty,
  validatePosition,
  validateSponsor,
  type FieldErrors,
  type PartyInput,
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
    reportError("[dashboard] write failed", error);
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

// Parties

export async function saveParty(id: string | null, input: Partial<PartyInput>): Promise<ActionResult> {
  return dashboardAction(async () => {
    const result = validateParty(input);
    if (!result.ok) return { ok: false, reason: "failed", errors: result.errors };
    return id ? guarded(() => updateParty(str(id), result.value)) : guarded(() => createParty(result.value));
  });
}

export async function removeParty(id: string): Promise<ActionResult> {
  return dashboardAction(() => guarded(() => deleteParty(str(id))));
}

// Finance entries

function readJson(value: FormDataEntryValue | null): Record<string, unknown> {
  if (typeof value !== "string") return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const asFile = (value: FormDataEntryValue | null): File | null => (value instanceof File && value.size > 0 ? value : null);

/**
 * Saves an entry with its receipt. The form data holds the fields as JSON ("data"), the full receipt ("receipt")
 * and its anonymized copy ("publicReceipt"). Both files are needed together, and on an edit they are optional
 * because the stored ones are kept.
 */
export async function saveFinanceEntry(id: string | null, formData: FormData): Promise<ActionResult> {
  return dashboardAction(async () => {
    const result = validateFinanceEntry(readJson(formData.get("data")));
    const errors: FieldErrors = result.ok ? {} : { ...result.errors };

    const entryId = id ? str(id) : null;
    const existing = entryId ? await getFinanceEntry(entryId) : null;
    if (entryId && !existing) return { ok: false, reason: "notFound" };

    const original = asFile(formData.get("receipt"));
    const anonymized = asFile(formData.get("publicReceipt"));
    // An entry saved before receipts existed can still be edited without one.
    const canSkipReceipt = !!existing;
    const party = result.ok && result.value.partyId ? await getParty(result.value.partyId) : null;
    if (result.ok && result.value.partyId && !party) errors.partyId = "invalidChoice";
    else if (party && party.kind !== (result.ok && result.value.type === "income" ? "donor" : "provider")) errors.partyId = "invalidChoice";

    let checkedOriginal: CheckedFile | null = null;
    let checkedPublic: CheckedFile | null = null;
    if (!original && !anonymized) {
      if (!canSkipReceipt) errors.receipt = "required";
    } else if (!original || !anonymized) {
      errors.receipt = original ? "notAnonymized" : "required";
    } else {
      const [full, safe] = await Promise.all([checkUpload(original, ORIGINAL_MIMES), checkUpload(anonymized, PUBLIC_MIMES)]);
      if (!full.ok) errors.receipt = full.error;
      else if (!safe.ok) errors.receipt = safe.error === "invalidFileType" ? "notAnonymized" : safe.error;
      else if ((await sha256(full.file.bytes)) === (await sha256(safe.file.bytes))) errors.receipt = "notAnonymized";
      else {
        checkedOriginal = full.file;
        checkedPublic = safe.file;
      }
    }
    if (!result.ok || Object.keys(errors).length > 0) return { ok: false, reason: "failed", errors };
    if (checkedOriginal && checkedPublic && !isStorageAvailable()) return { ok: false, reason: "failed", errors: { receipt: "uploadFailed" } };

    // Files go first, so a failed upload never leaves an entry without its receipt.
    let record: ReceiptRecord | undefined;
    if (checkedOriginal && checkedPublic) {
      const base = `${result.value.date}_${slugify(result.value.label) || "entry"}_${crypto.randomUUID().slice(0, 8)}`;
      try {
        // Providers get their own folder, donations and free text names share one.
        const folder = receiptFolderName(party?.kind === "provider" ? party.name : null);
        const [fileId, publicFileId] = await Promise.all([
          storeReceiptFile("private", folder, `${base}.${extensionFor(checkedOriginal.mime)}`, checkedOriginal.mime, checkedOriginal.bytes),
          storeReceiptFile("public", folder, `${base}_public.${extensionFor(checkedPublic.mime)}`, checkedPublic.mime, checkedPublic.bytes),
        ]);
        record = {
          receiptFileId: fileId,
          receiptPublicFileId: publicFileId,
          receiptName: checkedOriginal.name,
          receiptMime: checkedOriginal.mime,
          receiptPublicMime: checkedPublic.mime,
          receiptHash: await sha256(checkedOriginal.bytes),
        };
      } catch (error) {
        reportError("[dashboard] receipt upload failed", error);
        return { ok: false, reason: "failed", errors: { receipt: "uploadFailed" } };
      }
    }

    const discardNewFiles = () => {
      if (!record) return Promise.resolve();
      return Promise.all([deleteReceiptFile("private", record.receiptFileId), deleteReceiptFile("public", record.receiptPublicFileId)]).then(() => undefined);
    };

    try {
      if (entryId) {
        const found = await updateFinanceEntry(entryId, result.value, record);
        if (!found) {
          await discardNewFiles();
          return { ok: false, reason: "notFound" };
        }
        // The replaced receipt is no longer referenced.
        if (record) await Promise.all([deleteReceiptFile("private", existing?.receiptFileId), deleteReceiptFile("public", existing?.receiptPublicFileId)]);
      } else if (record) {
        await createFinanceEntry(result.value, record);
      }
      return done();
    } catch (error) {
      await discardNewFiles();
      if (isUniqueViolation(error) && violatedConstraint(error) === "finance_entries_tax_receipt_number_unique") {
        return { ok: false, reason: "failed", errors: { taxReceiptNumber: "duplicate" } };
      }
      if (isForeignKeyViolation(error)) return { ok: false, reason: "failed", errors: { partyId: "invalidChoice" } };
      reportError("[dashboard] write failed", error);
      return { ok: false, reason: "failed" };
    }
  });
}

export async function removeFinanceEntry(id: string): Promise<ActionResult> {
  return dashboardAction(() =>
    guarded(async () => {
      const removed = await deleteFinanceEntry(str(id));
      if (!removed) return false;
      await Promise.all([deleteReceiptFile("private", removed.receiptFileId), deleteReceiptFile("public", removed.receiptPublicFileId)]);
    }),
  );
}
