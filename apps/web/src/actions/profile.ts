"use server";

import { revalidatePath } from "next/cache";
import type { Profile } from "@osthelia/id-contract";
import { identityRequest } from "@/lib/identity/request";
import { mergeSocials, SOCIALS_MAX, toProfileInput, validateProfile, type ProfileErrors, type ProfileInput } from "@/lib/profile";

export type ProfileResult = { ok: true } | { ok: false; reason: "signedOut" | "failed" | "tooManyLinks"; errors?: ProfileErrors };

const failure = (status: number): ProfileResult => ({ ok: false, reason: status === 401 ? "signedOut" : "failed" });

/** Osthelia ID applies the change to the account of the session, never to another one. */
export async function saveProfile(input: ProfileInput): Promise<ProfileResult> {
  const current = await identityRequest<Profile>("/profile");
  if (!current.ok) return failure(current.status);
  const { errors, value } = validateProfile(input ?? {}, toProfileInput(current.data));
  if (Object.keys(errors).length) return { ok: false, reason: "failed", errors };
  const socials = mergeSocials(current.data.socials, value.socials);
  // Unchanged links are not sent, so they cannot make the rest of the save fail.
  const changed = JSON.stringify(socials) !== JSON.stringify(current.data.socials);
  if (changed && socials.length > SOCIALS_MAX) return { ok: false, reason: "tooManyLinks" };
  const saved = await identityRequest("/profile", { bio: value.bio || null, ...(changed && { socials }) });
  if (!saved.ok) return failure(saved.status);
  revalidatePath("/[locale]/profile", "page");
  return { ok: true };
}
