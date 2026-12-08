import { DeleteObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { CDN_URL } from "./catalog";

export function isCdnConfigured(): boolean {
  return !!(process.env.S3_ENDPOINT && process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY);
}

let client: S3Client | undefined;

function storage() {
  const region = process.env.S3_REGION;
  client ??= new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    // Infomaniak only accepts us-east-1, "auto" is what other S3 providers use.
    region: !region || region === "auto" ? "us-east-1" : region,
    forcePathStyle: true,
    // Infomaniak refuses the chunked uploads of the default checksums.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID!, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! },
  });
  return { client, bucket: process.env.S3_BUCKET! };
}

/** Every object of the bucket with its last change (ISO date). */
export async function listObjects(prefix?: string): Promise<Map<string, string>> {
  const { client, bucket } = storage();
  const objects = new Map<string, string>();
  let token: string | undefined;
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
    for (const object of page.Contents ?? []) {
      // Keys ending with a slash are empty folder markers.
      if (object.Key && !object.Key.endsWith("/")) objects.set(object.Key, object.LastModified?.toISOString() ?? "");
    }
    token = page.NextContinuationToken;
  } while (token);
  return objects;
}

export async function putWebp(key: string, body: Buffer): Promise<void> {
  const { client, bucket } = storage();
  await client.send(
    new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: "image/webp", CacheControl: "public, max-age=2592000", ACL: "public-read" }),
  );
}

export async function deleteObject(key: string): Promise<void> {
  const { client, bucket } = storage();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

/** Preview address read straight from the bucket, versioned so a replaced file is not shown from the cache. */
export function previewUrl(key: string, updatedAt: string): string {
  const base = (process.env.S3_PUBLIC_URL || CDN_URL).replace(/\/+$/, "");
  return `${base}/${key}?v=${Date.parse(updatedAt) || 0}`;
}
