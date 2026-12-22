import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { HOUR_MS, startOfHour } from "../time";
import type { Collector, UsageRecord } from "../types";

/** Size of S3 compatible buckets hosted outside the providers that have their own collector. */

export type BucketConfig = { source: "ovh" | "hetzner"; endpoint: string; region: string; bucket: string; accessKeyId: string; secretAccessKey: string };

export function parseBuckets(json: string): BucketConfig[] {
  const list: unknown = JSON.parse(json);
  const keys = ["source", "endpoint", "region", "bucket", "accessKeyId", "secretAccessKey"] as const;
  const valid = (entry: Record<string, unknown>) =>
    keys.every((key) => typeof entry?.[key] === "string" && entry[key]) && (entry.source === "ovh" || entry.source === "hetzner");
  if (!Array.isArray(list) || !list.every(valid)) throw new Error("CARBON_BUCKETS is not a list of complete ovh or hetzner buckets");
  return list as BucketConfig[];
}

async function bucketBytes({ endpoint, region, bucket, accessKeyId, secretAccessKey }: BucketConfig): Promise<number> {
  const client = new S3Client({ endpoint, region, credentials: { accessKeyId, secretAccessKey }, forcePathStyle: true });
  let bytes = 0;
  let token: string | undefined;
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token }));
    for (const object of page.Contents ?? []) bytes += object.Size ?? 0;
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return bytes;
}

export const bucketsCollector: Collector = {
  name: "s3-buckets",
  isConfigured: () => !!process.env.CARBON_BUCKETS,
  async collect(_coveredUntil, now) {
    const periodStart = startOfHour(now);
    const records: UsageRecord[] = [];
    for (const config of parseBuckets(process.env.CARBON_BUCKETS!)) {
      records.push({
        source: config.source,
        metric: "storage_gb_hour",
        // Two regions may hold a bucket of the same name.
        resourceKey: `${config.endpoint}/${config.bucket}`,
        label: config.bucket,
        periodStart,
        quantity: (await bucketBytes(config)) / 1e9,
      });
    }
    return { records, coveredUntil: new Date(periodStart.getTime() + HOUR_MS) };
  },
};
