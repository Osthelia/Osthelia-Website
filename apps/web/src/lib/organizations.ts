// Checks of the organization forms. Osthelia ID checks them again.
import type { SocialLink } from "@osthelia/id-contract";
import { toProfileInput, validateProfile, type ProfileError, type ProfileInput } from "./profile";
import type { ProfilePlatform } from "./team";

export const NAME_MAX = 255;
export const ROLE_NAME_MAX = 64;
export const URL_MAX = 2048;

export type OrganizationInput = { name: string; logo: string; logoLight: string; socials: ProfileInput["socials"] };
export type OrganizationField = "name" | "logo" | "logoLight" | ProfilePlatform;
export type OrganizationError = ProfileError | "required" | "invalidLink" | "invalidEmail";
export type OrganizationErrors = Partial<Record<OrganizationField, OrganizationError>>;

export const clean = (value: unknown) => (typeof value === "string" ? value.replaceAll("\0", "").trim() : "");

export function toOrganizationInput(organization: { name: string; logo: string | null; logo_light: string | null; socials: SocialLink[] }): OrganizationInput {
  const { socials } = toProfileInput({ bio: null, socials: organization.socials });
  return { name: organization.name, logo: organization.logo ?? "", logoLight: organization.logo_light ?? "", socials };
}

const isLink = (value: string) => value.length <= URL_MAX && value.startsWith("https://") && URL.canParse(value);

export function validateName(name: string, max = NAME_MAX): OrganizationError | undefined {
  if (!name) return "required";
  return name.length > max ? "tooLong" : undefined;
}

export const validateEmail = (email: string): OrganizationError | undefined => {
  if (!email) return "required";
  return email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? "invalidEmail" : undefined;
};

export function validateOrganization(raw: Partial<OrganizationInput>, stored?: OrganizationInput) {
  const social = validateProfile({ socials: raw.socials }, stored && { bio: "", socials: stored.socials });
  const errors: OrganizationErrors = { ...social.errors };
  const value: OrganizationInput = { name: clean(raw.name), logo: clean(raw.logo), logoLight: clean(raw.logoLight), socials: social.value.socials };
  const name = validateName(value.name);
  if (name) errors.name = name;
  for (const field of ["logo", "logoLight"] as const) {
    if (value[field] && value[field] !== stored?.[field] && !isLink(value[field])) errors[field] = "invalidLink";
  }
  return { errors, value };
}
