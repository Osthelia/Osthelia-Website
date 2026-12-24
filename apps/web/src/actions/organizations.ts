"use server";

// Osthelia ID only lets the account of the session change what it owns, and checks every value again.
import type { AccountOrganization } from "@osthelia/id-contract";
import { revalidatePath } from "next/cache";
import { identityRequest } from "@/lib/identity/request";
import {
  clean,
  ROLE_NAME_MAX,
  toOrganizationInput,
  validateEmail,
  validateName,
  validateOrganization,
  type OrganizationError,
  type OrganizationErrors,
  type OrganizationInput,
} from "@/lib/organizations";
import { mergeSocials } from "@/lib/profile";

export type OrganizationResult =
  { ok: true } | { ok: false; code?: string; signedOut?: boolean; errors?: OrganizationErrors & { email?: OrganizationError; role?: OrganizationError } };

async function send(path: string, body: unknown): Promise<OrganizationResult> {
  const result = await identityRequest(path, body);
  if (!result.ok) return { ok: false, code: result.code, signedOut: result.status === 401 };
  revalidatePath("/[locale]/organizations", "page");
  return { ok: true };
}

export async function saveOrganization(id: string, input: OrganizationInput): Promise<OrganizationResult> {
  const own = await identityRequest<AccountOrganization[]>("/organizations/mine");
  if (!own.ok) return { ok: false, signedOut: own.status === 401 };
  const current = own.data.find((organization) => organization.id === clean(id));
  if (!current) return { ok: false, code: "ORGANIZATION_NOT_FOUND" };
  const { errors, value } = validateOrganization(input ?? {}, toOrganizationInput(current));
  if (Object.keys(errors).length) return { ok: false, errors };
  const stored = toOrganizationInput(current);
  return send("/organizations/update", {
    id: current.id,
    // Only what changed, so that an old value does not block the rest.
    changes: {
      name: value.name,
      ...(value.logo !== stored.logo && { logo: value.logo || null }),
      ...(value.logoLight !== stored.logoLight && { logo_light: value.logoLight || null }),
      socials: mergeSocials(current.socials, value.socials),
    },
  });
}

export async function inviteMember(id: string, email: string): Promise<OrganizationResult> {
  const value = clean(email);
  const error = validateEmail(value);
  if (error) return { ok: false, errors: { email: error } };
  return send("/organization/invite-member", { organizationId: clean(id), email: value, role: "member" });
}

export async function cancelInvitation(invitationId: string) {
  return send("/organization/cancel-invitation", { invitationId: clean(invitationId) });
}

export async function setOwner(id: string, memberId: string, owner: boolean) {
  return send("/organization/update-member-role", { organizationId: clean(id), memberId: clean(memberId), role: owner ? "owner" : "member" });
}

export async function removeMember(id: string, memberId: string) {
  return send("/organization/remove-member", { organizationId: clean(id), memberIdOrEmail: clean(memberId) });
}

export async function leaveOrganization(id: string) {
  return send("/organization/leave", { organizationId: clean(id) });
}

export async function saveRole(id: string, roleId: string | null, name: string): Promise<OrganizationResult> {
  const value = clean(name);
  const error = validateName(value, ROLE_NAME_MAX);
  if (error) return { ok: false, errors: { role: error } };
  return roleId
    ? send("/organizations/roles/rename", { id: clean(id), role_id: clean(roleId), name: value })
    : send("/organizations/roles/create", { id: clean(id), name: value });
}

export async function deleteRole(id: string, roleId: string) {
  return send("/organizations/roles/delete", { id: clean(id), role_id: clean(roleId) });
}

export async function setMemberRoles(id: string, userId: string, roleIds: string[]) {
  return send("/organizations/members/roles", { id: clean(id), user_id: clean(userId), role_ids: Array.isArray(roleIds) ? roleIds.map(clean) : [] });
}

export async function answerInvitation(invitationId: string, accept: boolean) {
  return send(`/organization/${accept ? "accept" : "reject"}-invitation`, { invitationId: clean(invitationId) });
}
