// Profile pictures, uploaded or taken from a social account: re-encoded, moderated, then stored in the public bucket.
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { ErrorCode, type SocialProvider } from "@osthelia/id-contract";
import { APIError } from "better-auth/api";
import sharp from "sharp";

export const maxPictureBytes = 1024 * 1024;
// Providers are not resized by the browser first.
const maxImportBytes = 5 * 1024 * 1024;
const size = 512;
const minSide = 100;
const folder = "avatars";
const storageTimeoutMs = 10_000;
const ocrLanguages = "eng+fra+spa+por+deu";

const pictureHosts: Record<SocialProvider, string[]> = {
  discord: ["cdn.discordapp.com", "media.discordapp.net"],
  twitch: ["static-cdn.jtvnw.net"],
  twitter: ["pbs.twimg.com"],
};

export function providerOfPicture(image: string): SocialProvider | undefined {
  const url = URL.parse(image);
  if (url?.protocol !== "https:") return undefined;
  return (Object.keys(pictureHosts) as SocialProvider[]).find((provider) => pictureHosts[provider].includes(url.hostname));
}

/** The address of a large still version of a provider's picture. */
export function largePicture(source: string): string {
  const url = new URL(source);
  const provider = providerOfPicture(source);
  if (provider === "discord") {
    url.pathname = url.pathname.replace(/\.gif$/, ".png");
    url.searchParams.set("size", "512");
  }
  if (provider === "twitter") url.pathname = url.pathname.replace(/_normal(?=\.\w+$)/, "_400x400");
  return url.href;
}

export interface PictureService {
  /** Checks and stores an upload, and returns its public address. */
  publish(upload: Buffer): Promise<string>;
  /** Where the copy of this provider picture is kept, to tell whether it was already imported. */
  importedUrl(userId: string, source: string): string;
  /** Checks and stores a copy of a provider picture, like an upload. */
  importFrom(userId: string, source: string): Promise<string>;
  /** Deletes the file of a stored picture. Other addresses are left alone, and a failure is only logged. */
  remove(url: string | null | undefined): Promise<void>;
}

export interface PictureConfig {
  openaiApiKey: string;
  endpoint: string;
  region?: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicUrl: string;
}

const invalid = (message: string) => new APIError("BAD_REQUEST", { code: ErrorCode.INVALID_PICTURE, message });
const refused = () => new APIError("UNPROCESSABLE_ENTITY", { code: ErrorCode.PICTURE_REFUSED, message: "This picture is not allowed" });
export const picturesUnavailable = () =>
  new APIError("SERVICE_UNAVAILABLE", { code: ErrorCode.PICTURE_UNAVAILABLE, message: "Pictures can't be uploaded right now" });

/** A square WebP without metadata. Only the first frame of an animation is kept. */
export async function encodePicture(upload: Buffer, maxBytes = maxPictureBytes): Promise<Buffer> {
  if (upload.length === 0 || upload.length > maxBytes) throw invalid("The picture is empty or too large");
  try {
    const image = sharp(upload, { limitInputPixels: 4096 * 4096 });
    const { format, width = 0, height = 0 } = await image.metadata();
    if (!["png", "jpeg", "webp"].includes(format ?? "") || Math.min(width, height) < minSide) throw new Error("unsupported");
    return await image.autoOrient().resize(size, size, { fit: "cover", withoutEnlargement: true }).webp({ quality: 90 }).toBuffer();
  } catch {
    throw invalid(`Send a PNG, JPEG or WebP picture of at least ${minSide} pixels`);
  }
}

/** The text written in the picture, so that insults are moderated too. */
export async function readPictureText(picture: Buffer): Promise<string> {
  const input = await sharp(picture).flatten({ background: "#ffffff" }).resize(1024, 1024, { fit: "inside" }).greyscale().png().toBuffer();
  return new Promise((resolve, reject) => {
    const child = execFile(
      "tesseract",
      ["stdin", "stdout", "-l", ocrLanguages, "--psm", "11"],
      { timeout: 15_000, env: { ...process.env, OMP_THREAD_LIMIT: "1" } },
      (error, stdout) => (error ? reject(error) : resolve(stdout.replace(/\s+/g, " ").trim().slice(0, 2000))),
    );
    // A missing binary is reported by the callback.
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

async function download(source: string): Promise<Buffer> {
  // Only the providers' own hosts are fetched, without following redirects elsewhere.
  if (!providerOfPicture(source)) throw invalid("Unknown picture host");
  let response: Response;
  let body: Buffer;
  try {
    response = await fetch(largePicture(source), { redirect: "error", signal: AbortSignal.timeout(10_000) });
    body = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    console.error("[pictures] download failed", error);
    throw picturesUnavailable();
  }
  if (response.status === 429 || response.status >= 500) throw picturesUnavailable();
  if (!response.ok || body.length > maxImportBytes) throw invalid(`The provider's picture can't be used (${response.status})`);
  return body;
}

/** OpenAI's free moderation. Images are checked for sexual, violent and self-harm content, the text for everything. */
export async function moderatePicture(apiKey: string, picture: Buffer, text: string): Promise<boolean> {
  const response = await fetch("https://api.openai.com/v1/moderations", {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: "omni-moderation-latest",
      input: [
        { type: "image_url", image_url: { url: `data:image/webp;base64,${picture.toString("base64")}` } },
        // Stray shapes read as one or two letters are not worth sending.
        ...(/\p{L}{3}/u.test(text) ? [{ type: "text", text }] : []),
      ],
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Moderation answered ${response.status}`);
  const { results } = (await response.json()) as { results?: { flagged?: boolean }[] };
  if (!results?.length) throw new Error("Moderation answered without a result");
  return results.some((result) => result.flagged !== false);
}

export function pictureService(config: PictureConfig, readText = readPictureText): PictureService {
  const client = new S3Client({
    endpoint: config.endpoint,
    // Infomaniak only accepts us-east-1.
    region: !config.region || config.region === "auto" ? "us-east-1" : config.region,
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  });
  const base = `${config.publicUrl.replace(/\/+$/, "")}/${folder}/`;

  const urlOf = (name: string) => base + name;
  const importedName = (userId: string, source: string) => `${createHash("sha256").update(`${userId}\n${source}`).digest("hex").slice(0, 32)}.webp`;

  async function store(picture: Buffer, name: string): Promise<string> {
    let flagged: boolean;
    // A picture that could not be checked is not published.
    try {
      flagged = await moderatePicture(config.openaiApiKey, picture, await readText(picture));
    } catch (error) {
      console.error("[pictures] moderation failed", error);
      throw picturesUnavailable();
    }
    if (flagged) throw refused();

    try {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: `${folder}/${name}`,
          Body: picture,
          ContentType: "image/webp",
          CacheControl: "public, max-age=2592000",
          ACL: "public-read",
        }),
        { abortSignal: AbortSignal.timeout(storageTimeoutMs) },
      );
    } catch (error) {
      console.error("[pictures] upload failed", error);
      throw picturesUnavailable();
    }
    return urlOf(name);
  }

  return {
    async publish(upload) {
      return store(await encodePicture(upload), `${randomUUID()}.webp`);
    },
    importedUrl: (userId, source) => urlOf(importedName(userId, source)),
    async importFrom(userId, source) {
      return store(await encodePicture(await download(source), maxImportBytes), importedName(userId, source));
    },
    async remove(url) {
      if (!url?.startsWith(base)) return;
      try {
        await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: `${folder}/${url.slice(base.length)}` }), {
          abortSignal: AbortSignal.timeout(storageTimeoutMs),
        });
      } catch (error) {
        console.error("[pictures] file not deleted", error);
      }
    },
  };
}
