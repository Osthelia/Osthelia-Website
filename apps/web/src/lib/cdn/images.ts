import sharp from "sharp";
import type { ErrorCode } from "@/lib/dashboard/validation";
import { LOGO_SIZES, MAX_IMAGE_BYTES } from "./catalog";

const QUALITY = 90;
const RASTER = ["png", "jpeg", "webp"];

type Checked = { ok: true; bytes: Buffer; format: string; side: number } | { ok: false; error: ErrorCode };

/** Reads an uploaded picture and checks its size and real format. */
export async function checkImage(file: File, { vector }: { vector: boolean }): Promise<Checked> {
  const typeError: ErrorCode = vector ? "invalidLogo" : "invalidImage";
  if (file.size === 0) return { ok: false, error: "required" };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "fileTooLarge" };
  const bytes = Buffer.from(await file.arrayBuffer());
  try {
    const { format, width = 0, height = 0 } = await sharp(bytes).metadata();
    if (!format || !(RASTER.includes(format) || (vector && format === "svg"))) return { ok: false, error: typeError };
    // A full decode catches truncated files that still have a valid header.
    await sharp(bytes).stats();
    return { ok: true, bytes, format, side: Math.max(width, height) };
  } catch {
    return { ok: false, error: typeError };
  }
}

/** WebP copy fitting in `max` pixels, smaller pictures are not enlarged. */
export function toWebp(input: Buffer, max?: number): Promise<Buffer> {
  // Applies the EXIF orientation, which the WebP output does not keep.
  let image = sharp(input, { animated: true }).autoOrient();
  if (max) image = image.resize({ width: max, height: max, fit: "inside", withoutEnlargement: true });
  return image.webp({ quality: QUALITY }).toBuffer();
}

/** One square WebP per logo size, with transparent margins around a picture that is not square. */
export async function toLogoSizes(input: Buffer, format: string, side: number): Promise<{ size: number; body: Buffer }[]> {
  const largest = Math.max(...LOGO_SIZES);
  // A vector picture is drawn big enough before being scaled down.
  const density = format === "svg" && side > 0 ? Math.min(Math.ceil((72 * largest) / side), 100_000) : undefined;
  return Promise.all(
    LOGO_SIZES.map(async (size) => ({
      size,
      body: await sharp(input, { density })
        .autoOrient()
        .resize({ width: size, height: size, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .webp({ quality: QUALITY })
        .toBuffer(),
    })),
  );
}
