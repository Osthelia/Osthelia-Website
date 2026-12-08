import { headers } from "next/headers";

/** Address of the visitor, used as the rate limit key. */
export async function clientIp(): Promise<string> {
  const forwarded = (await headers()).get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || "unknown";
}
