"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/actions/dashboard";
import {
  assetKey,
  assetName,
  foldersOf,
  getCategory,
  LOGO_SIZES,
  logoKey,
  validateAsset,
  validateLogo,
  type AssetFiles,
  type Category,
  type LogoVariant,
} from "@/lib/cdn/catalog";
import { checkImage, toLogoSizes, toWebp } from "@/lib/cdn/images";
import { fetchOk, listSource, type SourceItem } from "@/lib/cdn/sources";
import { deleteObject, isCdnConfigured, listObjects, putWebp } from "@/lib/cdn/storage";
import { getDashboardWriteAccess } from "@/lib/dashboard/access";
import { str, type FieldErrors } from "@/lib/dashboard/validation";
import { reportError } from "@/lib/monitoring/report-error";

type Failure = Extract<ActionResult, { ok: false }>;

const DISABLED: Failure = { ok: false, reason: "disabled" };
const STALE: Failure = { ok: false, reason: "stale" };
const FAILED: Failure = { ok: false, reason: "failed" };
const NOT_FOUND: Failure = { ok: false, reason: "notFound" };

/** Why the CDN can't be changed right now, or null when it can. */
async function refusal(): Promise<Failure | null> {
  const access = await getDashboardWriteAccess();
  if (access === "stale") return STALE;
  return access === "allowed" && isCdnConfigured() ? null : DISABLED;
}

const invalid = (errors: FieldErrors): Failure => ({ ok: false, reason: "failed", errors });

const asFile = (value: FormDataEntryValue | null): File | null => (value instanceof File && value.size > 0 ? value : null);

/** Runs storage writes and refreshes the page, even when only some of them succeeded. */
async function write(task: () => Promise<void>): Promise<ActionResult> {
  try {
    await task();
    return { ok: true };
  } finally {
    revalidatePath("/dashboard/cdn");
  }
}

const hasName = (objects: Map<string, string>, category: Category, name: string) =>
  (!!category.nested || !name.includes("/")) && foldersOf(category).some((folder) => objects.has(assetKey(category, folder, name)));

/**
 * Adds or updates one element. The form data holds "category", "name", "replace" and one file per slot.
 * Without "replace" the name must be new. "target" is the exact name of a listed element being edited.
 */
export async function saveAsset(formData: FormData): Promise<ActionResult> {
  const refused = await refusal();
  if (refused) return refused;
  const category = getCategory(formData.get("category"));
  if (!category) return NOT_FOUND;
  const rawName = str(formData.get("name"));
  const replace = formData.get("replace") === "true";
  const target = formData.get("target");
  const editing = typeof target === "string" && target !== "";
  const files: AssetFiles = Object.fromEntries(category.slots.map((slot) => [slot.id, asFile(formData.get(slot.id))]));

  try {
    // A file already on the CDN keeps its name, even when it is not in the normalized form.
    const name = editing ? target : assetName(category, rawName);
    const exists = !!name && hasName(await listObjects(`${category.game}/${category.id}/`), category, name);
    if (editing && !exists) return NOT_FOUND;
    const errors: FieldErrors = validateAsset(category, rawName, files, !exists, editing);
    if (exists && !replace) errors.name = "duplicate";

    const uploads: { key: string; bytes: Buffer; max?: number }[] = [];
    for (const slot of category.slots) {
      const file = files[slot.id];
      if (!file || errors[slot.id]) continue;
      const checked = await checkImage(file, { vector: false });
      if (!checked.ok) errors[slot.id] = checked.error;
      else for (const output of slot.outputs) uploads.push({ key: assetKey(category, output.folder, name), bytes: checked.bytes, max: output.max });
    }
    if (Object.keys(errors).length > 0) return invalid(errors);

    return await write(async () => {
      for (const upload of uploads) await putWebp(upload.key, await toWebp(upload.bytes, upload.max));
    });
  } catch (error) {
    reportError("[cdn] upload failed", error);
    return FAILED;
  }
}

export async function removeAsset(categoryId: string, name: string): Promise<ActionResult> {
  const refused = await refusal();
  if (refused) return refused;
  const category = getCategory(categoryId);
  if (!category || typeof name !== "string" || !name) return NOT_FOUND;
  try {
    const objects = await listObjects(`${category.game}/${category.id}/`);
    // Only a name listed by the bucket can be deleted.
    if (!hasName(objects, category, name)) return NOT_FOUND;
    const keys = foldersOf(category)
      .map((folder) => assetKey(category, folder, name))
      .filter((key) => objects.has(key));
    return await write(async () => {
      for (const key of keys) await deleteObject(key);
    });
  } catch (error) {
    reportError("[cdn] delete failed", error);
    return FAILED;
  }
}

/** Files of an element of the game API that can be copied, and whether they are on the CDN. */
function filesOf(category: Category, item: SourceItem, objects: Map<string, string>) {
  return category.slots.flatMap((slot) => {
    const url = item.art[slot.id];
    if (!url) return [];
    return slot.outputs.map((output) => {
      const key = assetKey(category, output.folder, item.name);
      return { key, url, max: output.max, onCdn: objects.has(key) };
    });
  });
}

export type SyncPlan = { ok: true; items: { name: string; label: string; missing: boolean }[] } | Failure;

/** Compares the game API with the CDN. */
export async function planSync(categoryId: string): Promise<SyncPlan> {
  const refused = await refusal();
  if (refused) return refused;
  const category = getCategory(categoryId);
  if (!category?.synced) return NOT_FOUND;
  try {
    const [source, objects] = await Promise.all([listSource(category, { fresh: true }), listObjects(`${category.game}/${category.id}/`)]);
    const items = source.map((item) => ({ name: item.name, label: item.label, missing: filesOf(category, item, objects).some((file) => !file.onCdn) }));
    return { ok: true, items };
  } catch (error) {
    reportError("[cdn] sync check failed", error);
    return FAILED;
  }
}

/**
 * Copies one element from the game API, one call each so the progress can be shown.
 * With `force` the files already on the CDN are replaced. The page is refreshed by the caller at the end.
 */
export async function syncAsset(categoryId: string, name: string, force: boolean): Promise<ActionResult> {
  const refused = await refusal();
  if (refused) return refused;
  const category = getCategory(categoryId);
  if (!category?.synced) return NOT_FOUND;
  try {
    const item = (await listSource(category)).find((entry) => entry.name === name);
    if (!item) return NOT_FOUND;
    const objects = await listObjects(`${category.game}/${category.id}/`);
    const downloads = new Map<string, Buffer>();
    for (const file of filesOf(category, item, objects)) {
      if (file.onCdn && force !== true) continue;
      let source = downloads.get(file.url);
      if (!source) downloads.set(file.url, (source = Buffer.from(await (await fetchOk(file.url)).arrayBuffer())));
      await putWebp(file.key, await toWebp(source, file.max));
    }
    return { ok: true };
  } catch (error) {
    reportError("[cdn] sync failed", error);
    return FAILED;
  }
}

/** Converts a logo to every size. The form data holds "owner", "variant" and "file". */
export async function saveLogo(formData: FormData): Promise<ActionResult> {
  const refused = await refusal();
  if (refused) return refused;
  const input = { owner: str(formData.get("owner")), variant: str(formData.get("variant")), file: asFile(formData.get("file")) };
  const errors: FieldErrors = validateLogo(input);
  if (Object.keys(errors).length > 0 || !input.file) return invalid(errors);

  try {
    const checked = await checkImage(input.file, { vector: true });
    if (!checked.ok) return invalid({ file: checked.error });
    if (checked.format !== "svg" && checked.side < Math.max(...LOGO_SIZES)) return invalid({ file: "logoTooSmall" });
    const sizes = await toLogoSizes(checked.bytes, checked.format, checked.side);
    return await write(async () => {
      for (const { size, body } of sizes) await putWebp(logoKey(input.owner, input.variant as LogoVariant, size), body);
    });
  } catch (error) {
    reportError("[cdn] logo upload failed", error);
    return FAILED;
  }
}
