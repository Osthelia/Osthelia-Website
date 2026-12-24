// Upload and removal of the Osthelia profile picture, from the browser with the visitor's own session.
import type { ImagePreset } from "@osthelia/dashboard-ui/lib/image";

export const PICTURE_PRESET: ImagePreset = {
  accept: ["image/png", "image/jpeg", "image/webp"],
  maxMb: 10,
  minSide: 100,
  aspect: 1,
  ratioLabel: "1:1",
  outputMax: 512,
  allowPadding: true,
  keepGif: false,
};

export type PictureError = "invalid" | "refused" | "unavailable" | "rateLimited" | "signedOut" | "failed";

const ERRORS: Record<string, PictureError> = {
  INVALID_PICTURE: "invalid",
  VALIDATION_ERROR: "invalid",
  PICTURE_REFUSED: "refused",
  PICTURE_UNAVAILABLE: "unavailable",
  RATE_LIMITED: "rateLimited",
};

async function send(path: string, body: object): Promise<PictureError | null> {
  try {
    const response = await fetch(`/o-id${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (response.ok) return null;
    if (response.status === 401) return "signedOut";
    if (response.status === 413) return "invalid";
    const data = (await response.json().catch(() => null)) as { code?: string } | null;
    return ERRORS[data?.code ?? ""] ?? "failed";
  } catch {
    return "failed";
  }
}

const base64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export async function uploadPicture(file: File): Promise<PictureError | null> {
  return send("/profile/picture", { image: await base64(file) });
}

export const removePicture = () => send("/profile", { picture_account: null });
