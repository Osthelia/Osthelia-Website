// Checks and merges of the profile form. Osthelia ID checks the sizes again.
import type { SocialLink } from "@osthelia/id-contract";
import { PROFILE_PLATFORMS, type ProfilePlatform } from "./team";

export const BIO_MAX = 2000;
export const HANDLE_MAX = 256;
export const SOCIALS_MAX = 20;

export type ProfileInput = { bio: string; socials: Record<ProfilePlatform, string> };
export type ProfileError = "tooLong" | "invalidHandle";
export type ProfileErrors = Partial<Record<"bio" | ProfilePlatform, ProfileError>>;

const platformOf = (name: string) => {
  const lower = name.toLowerCase();
  const key = lower === "x" ? "twitter" : lower;
  return PROFILE_PLATFORMS.find((platform) => platform === key);
};

/** One field per platform, filled with the first link of each. */
export function toProfileInput({ bio, socials }: { bio: string | null; socials: SocialLink[] }): ProfileInput {
  const fields = Object.fromEntries(PROFILE_PLATFORMS.map((platform) => [platform, ""])) as ProfileInput["socials"];
  for (const { platform, handle } of socials) {
    const known = platformOf(platform);
    if (known) fields[known] ||= handle;
  }
  return { bio: bio ?? "", socials: fields };
}

const isHandle = (value: string) => {
  if (/^https:\/\//i.test(value)) return URL.canParse(value);
  return /^@?[\w.-]+(#\d{4})?$/.test(value);
};

/** A link left as stored is not checked again, so that an old value does not block the rest of the form. */
export function validateProfile(raw: Partial<ProfileInput>, stored?: ProfileInput): { errors: ProfileErrors; value: ProfileInput } {
  const errors: ProfileErrors = {};
  const text = (value: unknown) => (typeof value === "string" ? value.replaceAll("\0", "").trim() : "");
  const bio = text(raw.bio).replaceAll("\r\n", "\n");
  if (bio.length > BIO_MAX) errors.bio = "tooLong";

  const socials = Object.fromEntries(PROFILE_PLATFORMS.map((platform) => [platform, text(raw.socials?.[platform])])) as ProfileInput["socials"];
  for (const platform of PROFILE_PLATFORMS) {
    const handle = socials[platform];
    if (handle === stored?.socials[platform].trim()) continue;
    if (handle.length > HANDLE_MAX) errors[platform] = "tooLong";
    else if (handle && !isHandle(handle)) errors[platform] = "invalidHandle";
  }
  return { errors, value: { bio, socials } };
}

/** Keeps the order and the untouched links. A changed field replaces every link of its platform. */
export function mergeSocials(current: SocialLink[], fields: ProfileInput["socials"]): SocialLink[] {
  const stored = toProfileInput({ bio: null, socials: current }).socials;
  const changed = new Set(PROFILE_PLATFORMS.filter((platform) => fields[platform] !== stored[platform].trim()));
  const placed = new Set<ProfilePlatform>();
  const merged = current.flatMap((social) => {
    const platform = platformOf(social.platform);
    if (!platform || !changed.has(platform)) return [social];
    if (placed.has(platform) || !fields[platform]) return [];
    placed.add(platform);
    return [{ platform: social.platform, handle: fields[platform] }];
  });
  const added = [...changed].filter((platform) => !placed.has(platform) && fields[platform]).map((platform) => ({ platform, handle: fields[platform] }));
  return [...merged, ...added];
}
