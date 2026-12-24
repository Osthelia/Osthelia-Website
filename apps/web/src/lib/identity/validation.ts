// Field checks shared by the identity forms and their server actions. Osthelia ID checks everything again.
import type { ErrorCode, FieldErrors } from "@/lib/dashboard/validation";

export const PAGE_URL_KEYS = ["verifyEmail", "resetPassword", "organizationInvitation", "login"] as const;
export const LEGAL_LINK_KEYS = ["terms", "privacy"] as const;
export const COLOR_KEYS = ["accentColor", "backgroundColor"] as const;
export const CLIENT_AUTH_METHODS = ["client_secret_basic", "client_secret_post", "none"] as const;

export type SiteInput = {
  name: string;
  slug: string;
  host: string;
  homeUrl: string;
  emailFrom: string;
  defaultLocale: string;
  locales: string;
  redirectOrigins: string;
  webhookUrl: string;
  serviceScopes: string;
  pageUrls: Record<string, string>;
  legalLinks: Record<string, string>;
  branding: Record<string, string>;
};

export type ClientInput = {
  name: string;
  redirectUris: string;
  postLogoutUris: string;
  scope: string;
  authMethod: string;
  skipConsent: boolean;
  endSession: boolean;
  disabled: boolean;
  internal: boolean;
  openToAll: boolean;
  allowedGroupIds: string[];
};

export const lines = (value: string) =>
  value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

function parseUrl(value: string) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isWebUrl(value: string) {
  const url = parseUrl(value);
  return !!url && ["http:", "https:"].includes(url.protocol) && value.length <= 2048;
}

/** Plain http is only accepted for this machine, as in Osthelia ID. */
function isInsecure({ protocol, hostname }: URL) {
  return protocol === "http:" && !/^(localhost|.+\.localhost|\[::1\]|127(\.\d{1,3}){3})$/.test(hostname);
}

function urlError(value: string): ErrorCode | undefined {
  if (!isWebUrl(value)) return "invalidUrl";
  if (isInsecure(new URL(value))) return "insecureUrl";
}

const originError = (value: string) => urlError(value) ?? (new URL(value).origin === value ? undefined : "invalidOrigin");

/** Custom schemes are left to Osthelia ID, which knows the client's type. */
function redirectUriError(value: string): ErrorCode | undefined {
  const url = parseUrl(value);
  if (!url || value.includes("#") || url.username || url.password || ["javascript:", "data:", "vbscript:"].includes(url.protocol)) {
    return "invalidRedirectUri";
  }
  if (isInsecure(url)) return "insecureUrl";
}

const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const validateAccountId = (value: string): FieldErrors => (value.trim() ? {} : { userId: "required" });

export const validateEmail = (value: string): FieldErrors => (!value.trim() ? { email: "required" } : isEmail(value.trim()) ? {} : { email: "invalidEmail" });

export function validateGroup({ slug, description }: { slug: string; description: string }): FieldErrors {
  const errors: FieldErrors = {};
  if (!slug.trim()) errors.slug = "required";
  else if (!/^[a-z0-9][a-z0-9:_-]{0,63}$/.test(slug.trim())) errors.slug = "invalidSlug";
  if (description.length > 500) errors.description = "tooLong";
  return errors;
}

export function validateSite(input: SiteInput, { centralSlug = false } = {}): FieldErrors {
  const errors: FieldErrors = {};
  for (const key of ["name", "host", "homeUrl", "emailFrom", "defaultLocale"] as const) if (!input[key].trim()) errors[key] = "required";
  if (!centralSlug && !/^[a-z0-9-]{1,64}$/.test(input.slug.trim())) errors.slug = input.slug.trim() ? "invalidSlug" : "required";
  if (input.host.trim() && !/^[a-z0-9.-]{1,253}(:\d{1,5})?$/i.test(input.host.trim())) errors.host = "invalidHost";
  if (input.emailFrom.trim() && !isEmail(input.emailFrom.trim())) errors.emailFrom = "invalidEmail";
  for (const key of ["homeUrl", "webhookUrl"] as const) {
    const error = input[key].trim() ? urlError(input[key].trim()) : undefined;
    if (error) errors[key] = error;
  }
  const origins = lines(input.redirectOrigins).map(originError).find(Boolean);
  if (origins) errors.redirectOrigins = origins;
  for (const [group, values] of [
    ["pageUrls", input.pageUrls],
    ["legalLinks", input.legalLinks],
    ["branding", input.branding],
  ] as const) {
    for (const [key, raw] of Object.entries(values)) {
      const value = raw.trim();
      if (!value) continue;
      if ((COLOR_KEYS as readonly string[]).includes(key)) {
        if (!/^#(?:[0-9a-f]{3}){1,2}$/i.test(value)) errors[`${group}.${key}`] = "invalidColor";
      } else if (group !== "branding") {
        const error = urlError(value);
        if (error) errors[`${group}.${key}`] = error;
      } else if (key === "logoUrl" && !isWebUrl(value)) errors[`${group}.${key}`] = "invalidUrl";
    }
  }
  return errors;
}

export function validateClient(input: ClientInput): FieldErrors {
  const errors: FieldErrors = {};
  if (!input.name.trim()) errors.name = "required";
  if (!lines(input.redirectUris).length) errors.redirectUris = "required";
  for (const key of ["redirectUris", "postLogoutUris"] as const) {
    const error = lines(input[key]).map(redirectUriError).find(Boolean);
    if (error) errors[key] = error;
  }
  if (!(CLIENT_AUTH_METHODS as readonly string[]).includes(input.authMethod)) errors.authMethod = "invalidChoice";
  if (typeof input.internal !== "boolean") errors.internal = "invalidChoice";
  const groups: unknown = input.allowedGroupIds;
  if (!Array.isArray(groups) || groups.length > 50 || !groups.every((id) => typeof id === "string" && id)) errors.allowedGroupIds = "invalidChoice";
  if (typeof input.openToAll !== "boolean") errors.openToAll = "invalidChoice";
  else if (input.openToAll && input.internal === true) errors.openToAll = "internalNotOpen";
  return errors;
}
