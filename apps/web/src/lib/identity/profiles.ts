// Account profiles read with the service key of the site, so that public pages can show them without a visitor session.
import type { Profile } from "@osthelia/id-contract";

const BATCH = 100;

export type LookupError = "serviceKeyRefused" | "serviceKeyScope" | "lookupUnavailable";

class ProfileLookupError extends Error {
  constructor(readonly status: number) {
    super(`Profile lookup failed with status ${status}`);
  }
}

/** Why a lookup failed, as an error code of the dashboard. */
export function lookupError(error: unknown): LookupError {
  const status = error instanceof ProfileLookupError ? error.status : 0;
  return status === 401 ? "serviceKeyRefused" : status === 403 ? "serviceKeyScope" : "lookupUnavailable";
}

export const isProfileLookupConfigured = () => !!(process.env.OSTHELIA_ID_INTERNAL_URL && process.env.OSTHELIA_ID_SERVICE_KEY);

/** Unknown and deleted accounts are missing from the result. Throws when Osthelia ID cannot answer. An empty list still checks the key. */
export async function fetchProfiles(ids: string[]): Promise<Profile[]> {
  const base = process.env.OSTHELIA_ID_INTERNAL_URL;
  const key = process.env.OSTHELIA_ID_SERVICE_KEY;
  if (!base || !key) throw new Error("OSTHELIA_ID_INTERNAL_URL and OSTHELIA_ID_SERVICE_KEY are required to read profiles");
  const profiles: Profile[] = [];
  for (let start = 0; start === 0 || start < ids.length; start += BATCH) {
    const response = await fetch(new URL("/internal/profiles", base), {
      method: "POST",
      cache: "no-store",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ ids: ids.slice(start, start + BATCH) }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new ProfileLookupError(response.status);
    profiles.push(...((await response.json()) as { users: Profile[] }).users);
  }
  return profiles;
}
