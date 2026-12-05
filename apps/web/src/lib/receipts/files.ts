import type { FieldErrors } from "@/lib/dashboard/validation";

export const ORIGINAL_MIMES = ["application/pdf", "image/png", "image/jpeg", "image/webp"] as const;
export const PUBLIC_MIMES = ["image/png", "image/jpeg"] as const;
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

const EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export function extensionFor(mime: string): string {
  return EXTENSIONS[mime] ?? "bin";
}

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) => signature.every((value, index) => bytes[offset + index] === value);

/** Real type from the first bytes, the declared type of an upload cannot be trusted. */
export function sniffMime(bytes: Uint8Array): string | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return "application/pdf";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

export type CheckedFile = { bytes: Uint8Array; mime: string; name: string };

type Checked = { ok: true; file: CheckedFile } | { ok: false; error: NonNullable<FieldErrors["receipt"]> };

/** Reads an uploaded file and checks its size and its real type. */
export async function checkUpload(file: File, allowed: readonly string[]): Promise<Checked> {
  if (file.size === 0) return { ok: false, error: "required" };
  if (file.size > MAX_RECEIPT_BYTES) return { ok: false, error: "fileTooLarge" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniffMime(bytes);
  if (!mime || !allowed.includes(mime)) return { ok: false, error: "invalidFileType" };
  // Drops any path and keeps the name short, it is only displayed.
  const name = file.name.split(/[/\\]/).pop()?.slice(0, 120) || "receipt";
  return { ok: true, file: { bytes, mime, name } };
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
