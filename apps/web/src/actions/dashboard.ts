"use server";

import { revalidatePath } from "next/cache";
import {
  createFinanceEntry,
  createNews,
  createParty,
  createPosition,
  createSponsor,
  createTeamMember,
  deleteTeamMember,
  updateTeamMember,
  deleteFinanceEntry,
  deleteNews,
  deleteParty,
  deletePosition,
  deleteSponsor,
  setSponsorLogo,
  isForeignKeyViolation,
  isUniqueViolation,
  violatedConstraint,
  updateFinanceEntry,
  updateNews,
  updateParty,
  updatePosition,
  updateSponsor,
  type ReceiptRecord,
} from "@/db/mutations";
import {
  createCarbonAction,
  deleteCarbonAction,
  updateCarbonAction,
  createCarbonFactor,
  createCarbonInvoice,
  createCarbonMilestone,
  deleteCarbonMilestone,
  updateCarbonMilestone,
  deleteCarbonFactor,
  deleteCarbonInvoice,
  updateCarbonFactor,
  updateCarbonInvoice,
} from "@/db/carbon";
import { getFinanceEntry, getNewsContent, getParty } from "@/db/queries";
import { NEWS_IMAGE_MAX, newsImageKey, sponsorLogoKey } from "@/lib/cdn/catalog";
import { checkImage, toSponsorLogo, toWebp } from "@/lib/cdn/images";
import { bucketUrl, deleteObject, isCdnConfigured, putWebp } from "@/lib/cdn/storage";
import { receiptFolderName } from "@/lib/finance";
import { getDashboardWriteAccess } from "@/lib/dashboard/access";
import { checkUpload, extensionFor, ORIGINAL_MIMES, PUBLIC_MIMES, sha256, type CheckedFile } from "@/lib/receipts/files";
import { newsImageKeys, sanitizeNewsContent } from "@/lib/news-content";
import { fetchProfiles, lookupError } from "@/lib/identity/profiles";
import { reportError } from "@/lib/monitoring/report-error";
import { deleteReceiptFile, isStorageAvailable, storeReceiptFile } from "@/lib/receipts/storage";
import {
  slugify,
  str,
  validateCarbonAction,
  validateCarbonFactor,
  validateCarbonInvoice,
  validateCarbonMilestone,
  validateFinanceEntry,
  validateNews,
  validateParty,
  validatePosition,
  validateSponsor,
  validateTeamMember,
  type TeamMemberInput,
  type FieldErrors,
  type NewsInput,
  type PartyInput,
  type PositionInput,
  type ErrorCode,
  type CarbonActionInput,
  type CarbonFactorInput,
  type CarbonInvoiceInput,
  type CarbonMilestoneInput,
} from "@/lib/dashboard/validation";

export type ActionResult = { ok: true } | { ok: false; reason: "disabled" | "stale" | "notFound" | "failed"; errors?: FieldErrors };

/** Every exported action goes through here, so none can forget the access check. */
async function dashboardAction(run: () => Promise<ActionResult>): Promise<ActionResult> {
  const access = await getDashboardWriteAccess();
  if (access !== "allowed") return { ok: false, reason: access === "stale" ? "stale" : "disabled" };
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

const logoError = (code: ErrorCode): ActionResult => ({ ok: false, reason: "failed", errors: { logo: code } });

async function storeSponsorLogo(slug: string, image: Buffer): Promise<ActionResult> {
  const key = sponsorLogoKey(slug);
  try {
    await putWebp(key, image);
  } catch (error) {
    reportError("[dashboard] sponsor logo upload failed", error);
    return logoError("logoUploadFailed");
  }
  return guarded(() => setSponsorLogo(slug, bucketUrl(key, new Date().toISOString())));
}

/** A file left on the CDN is harmless, so a failure is only reported. */
async function dropSponsorLogo(slug: string) {
  if (!isCdnConfigured()) return;
  try {
    await deleteObject(sponsorLogoKey(slug));
  } catch (error) {
    reportError("[dashboard] sponsor logo delete failed", error);
  }
}

/** The form data holds "slug" (edit only), "name", "href", "description", "logo" (file) and "removeLogo". */
export async function saveSponsor(formData: FormData): Promise<ActionResult> {
  return dashboardAction(async () => {
    const slug = str(formData.get("slug"));
    const file = formData.get("logo");
    const logo = file instanceof File ? file : null;
    const removeLogo = formData.get("removeLogo") === "true";
    const result = validateSponsor({ name: str(formData.get("name")), href: str(formData.get("href")), description: str(formData.get("description")), logo });
    if (!result.ok) return { ok: false, reason: "failed", errors: result.errors };

    let image: Buffer | null = null;
    if (logo) {
      if (!isCdnConfigured()) return logoError("cdnUnavailable");
      const checked = await checkImage(logo, { vector: true });
      if (!checked.ok) return logoError(checked.error);
      image = await toSponsorLogo(checked.bytes, checked.format, checked.side);
    }

    if (!slug) {
      const newSlug = slugify(result.value.name);
      const created = await guarded(() => createSponsor(result.value), "name");
      if (!created.ok || !image) return created;
      const stored = await storeSponsorLogo(newSlug, image);
      // Undone so the form can be sent again.
      if (!stored.ok) await guarded(() => deleteSponsor(newSlug));
      return stored;
    }

    const updated = await guarded(() => updateSponsor(slug, result.value));
    if (!updated.ok) return updated;
    if (image) return storeSponsorLogo(slug, image);
    if (!removeLogo) return updated;
    const removed = await guarded(() => setSponsorLogo(slug, null));
    if (removed.ok) await dropSponsorLogo(slug);
    return removed;
  });
}

export async function removeSponsor(slug: string): Promise<ActionResult> {
  return dashboardAction(async () => {
    const result = await guarded(() => deleteSponsor(str(slug)));
    if (result.ok) await dropSponsorLogo(str(slug));
    return result;
  });
}

// Team

/** The account is only chosen when adding, an edit changes the category and roles. */
export async function saveTeamMember(editing: boolean, input: Partial<TeamMemberInput>): Promise<ActionResult> {
  return dashboardAction(async () => {
    const result = validateTeamMember(input);
    if (!result.ok) return { ok: false, reason: "failed", errors: result.errors };
    if (editing) return guarded(() => updateTeamMember(result.value));
    try {
      const [profile] = await fetchProfiles([result.value.userId]);
      if (!profile) return { ok: false, reason: "failed", errors: { userId: "invalidChoice" } };
    } catch (error) {
      reportError("[dashboard] account lookup failed", error);
      return { ok: false, reason: "failed", errors: { userId: lookupError(error) } };
    }
    return guarded(() => createTeamMember(result.value), "userId");
  });
}

export async function removeTeamMember(userId: string): Promise<ActionResult> {
  return dashboardAction(() => guarded(() => deleteTeamMember(str(userId))));
}

// News

/** Deletes the pictures of an article that its content no longer uses. A failure only leaves a harmless file. */
async function dropNewsImages(before: string | null, after: string) {
  if (!before || !isCdnConfigured()) return;
  const kept = new Set(newsImageKeys(after));
  for (const key of newsImageKeys(before).filter((candidate) => !kept.has(candidate))) {
    try {
      await deleteObject(key);
    } catch (error) {
      reportError("[dashboard] news image delete failed", error);
    }
  }
}

export async function saveNews(id: string | null, input: Partial<NewsInput>): Promise<ActionResult> {
  return dashboardAction(async () => {
    // Sanitized first, so a content reduced to nothing by the cleaning is rejected as empty.
    const result = validateNews({ ...input, content: sanitizeNewsContent(str(input.content)) });
    if (!result.ok) return { ok: false, reason: "failed", errors: result.errors };
    // The slug comes from the title, so a clash is reported on it.
    if (!id) return guarded(() => createNews(result.value), "title");
    const before = await getNewsContent(str(id)).catch(() => null);
    const updated = await guarded(() => updateNews(str(id), result.value));
    if (updated.ok) await dropNewsImages(before, result.value.content);
    return updated;
  });
}

export type NewsImageResult = { ok: true; url: string } | { ok: false; error: ErrorCode; stale?: boolean };

/** Uploads a picture inserted in an article. The form data holds "image" (file). */
export async function uploadNewsImage(formData: FormData): Promise<NewsImageResult> {
  // Same access check as dashboardAction, with its own result type.
  const access = await getDashboardWriteAccess();
  if (access !== "allowed") return { ok: false, error: "imageUploadFailed", stale: access === "stale" };
  const file = formData.get("image");
  if (!(file instanceof File)) return { ok: false, error: "required" };
  if (!isCdnConfigured()) return { ok: false, error: "cdnUnavailable" };
  const checked = await checkImage(file, { vector: false });
  if (!checked.ok) return { ok: false, error: checked.error };
  const key = newsImageKey(crypto.randomUUID());
  try {
    await putWebp(key, await toWebp(checked.bytes, NEWS_IMAGE_MAX));
  } catch (error) {
    reportError("[dashboard] news image upload failed", error);
    return { ok: false, error: "imageUploadFailed" };
  }
  return { ok: true, url: bucketUrl(key, new Date().toISOString()) };
}

export async function removeNews(id: string): Promise<ActionResult> {
  return dashboardAction(async () => {
    const before = await getNewsContent(str(id)).catch(() => null);
    const result = await guarded(() => deleteNews(str(id)));
    if (result.ok) await dropNewsImages(before, "");
    return result;
  });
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

// Carbon factors

export async function saveCarbonFactor(id: string | null, input: CarbonFactorInput): Promise<ActionResult> {
  return dashboardAction(async () => {
    const result = validateCarbonFactor(input ?? {});
    if (!result.ok) return { ok: false, reason: "failed", errors: result.errors };
    // One factor per source, metric and start date.
    return guarded(() => (id ? updateCarbonFactor(str(id), result.value) : createCarbonFactor(result.value)), "validFrom");
  });
}

export async function removeCarbonFactor(id: string): Promise<ActionResult> {
  return dashboardAction(() => guarded(() => deleteCarbonFactor(str(id))));
}

export async function saveCarbonInvoice(id: string | null, input: CarbonInvoiceInput): Promise<ActionResult> {
  return dashboardAction(async () => {
    const result = validateCarbonInvoice(input ?? {});
    if (!result.ok) return { ok: false, reason: "failed", errors: result.errors };
    return guarded(() => (id ? updateCarbonInvoice(str(id), result.value) : createCarbonInvoice(result.value)));
  });
}

export async function removeCarbonInvoice(id: string): Promise<ActionResult> {
  return dashboardAction(() => guarded(() => deleteCarbonInvoice(str(id))));
}

export async function saveCarbonAction(id: string | null, input: CarbonActionInput): Promise<ActionResult> {
  return dashboardAction(async () => {
    const result = validateCarbonAction(input ?? {});
    if (!result.ok) return { ok: false, reason: "failed", errors: result.errors };
    return guarded(() => (id ? updateCarbonAction(str(id), result.value) : createCarbonAction(result.value)));
  });
}

export async function removeCarbonAction(id: string): Promise<ActionResult> {
  return dashboardAction(() => guarded(() => deleteCarbonAction(str(id))));
}

export async function saveCarbonMilestone(id: string | null, input: CarbonMilestoneInput): Promise<ActionResult> {
  return dashboardAction(async () => {
    const result = validateCarbonMilestone(input ?? {});
    if (!result.ok) return { ok: false, reason: "failed", errors: result.errors };
    return guarded(() => (id ? updateCarbonMilestone(str(id), result.value) : createCarbonMilestone(result.value)));
  });
}

export async function removeCarbonMilestone(id: string): Promise<ActionResult> {
  return dashboardAction(() => guarded(() => deleteCarbonMilestone(str(id))));
}
