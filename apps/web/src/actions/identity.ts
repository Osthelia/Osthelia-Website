"use server";

// Account, site and OAuth client management. Osthelia ID checks the admin, the strong session and the values on every call.
import type { AccountActivityPage, AdminSite, AdminUser, GroupMember } from "@osthelia/id-contract";
import { revalidatePath } from "next/cache";
import type { FieldErrors } from "@/lib/dashboard/validation";
import { identityRequest } from "@/lib/identity/request";
import {
  lines,
  validateAccountId,
  validateClient,
  validateEmail,
  validateGroup,
  validateSite,
  type ClientInput,
  type SiteInput,
} from "@/lib/identity/validation";

export type IdentityFailure = { ok: false; reason: "disabled" | "notFound" | "failed"; errors?: FieldErrors; code?: string; message?: string };
export type IdentityResult<T = undefined> = { ok: true; data?: T } | IdentityFailure;

async function call<T>(path: string, body?: unknown): Promise<IdentityResult<T>> {
  const result = await identityRequest<T>(path, body);
  if (result.ok) {
    if (body !== undefined) revalidatePath("/dashboard", "layout");
    return { ok: true, data: result.data };
  }
  return { ok: false, reason: result.status === 404 ? "notFound" : "failed", code: result.code, message: result.message };
}

const invalid = (errors: FieldErrors): IdentityFailure | null => (Object.keys(errors).length ? { ok: false, reason: "failed", errors } : null);
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const query = (values: Record<string, string>) => new URLSearchParams(Object.entries(values).filter(([, value]) => value)).toString();

// Accounts

export async function changeAccountEmail(userId: string, email: string) {
  return invalid(validateEmail(text(email))) ?? call("/admin/users/change-email", { user_id: text(userId), email: text(email) });
}

export async function resetAccountTwoFactor(userId: string) {
  return call("/admin/users/reset-two-factor", { user_id: text(userId) });
}

export async function revokeAccountSessions(userId: string) {
  return call("/admin/users/revoke-sessions", { user_id: text(userId) });
}

export async function removeAccountPicture(userId: string) {
  return call("/admin/users/remove-picture", { user_id: text(userId) });
}

export async function deleteAccount(userId: string) {
  return call("/admin/users/delete", { user_id: text(userId) });
}

export async function searchAccounts(search: string) {
  return call<AdminUser[]>(`/admin/users?${query({ query: text(search).slice(0, 320), limit: "20" })}`);
}

// Admins and groups

export async function addAdmin(userId: string) {
  return invalid(validateAccountId(text(userId))) ?? call("/admin/admins/add", { user_id: text(userId) });
}

export async function removeAdmin(userId: string) {
  return call("/admin/admins/remove", { user_id: text(userId) });
}

export async function createGroup(input: { slug: string; description: string }) {
  const values = { slug: text(input.slug), description: text(input.description) };
  return invalid(validateGroup(values)) ?? call("/admin/groups/create", { slug: values.slug, description: values.description || null });
}

export async function deleteGroup(groupId: string) {
  return call("/admin/groups/delete", { group_id: text(groupId) });
}

export async function listGroupMembers(groupId: string) {
  return call<GroupMember[]>(`/admin/groups/members?${query({ group_id: text(groupId) })}`);
}

export async function addGroupMember(groupId: string, userId: string) {
  return invalid(validateAccountId(text(userId))) ?? call("/admin/groups/add-member", { group_id: text(groupId), user_id: text(userId) });
}

export async function removeGroupMember(groupId: string, userId: string) {
  return call("/admin/groups/remove-member", { group_id: text(groupId), user_id: text(userId) });
}

// Organization claims

export async function decideClaim(id: string, approve: boolean) {
  return call("/admin/organization-claims/decide", { id: text(id), approve: approve === true });
}

// Sites

/** Empty options are left out, and options the form does not know are kept. */
function options(known: Record<string, string>, existing: Record<string, string> = {}) {
  const kept = Object.entries(existing).filter(([key]) => !(key in known));
  const filled = Object.entries(known)
    .map(([key, value]) => [key, text(value)])
    .filter(([, value]) => value);
  return Object.fromEntries([...kept, ...filled]);
}

export async function saveSite(id: string | null, input: SiteInput) {
  const sites = await call<AdminSite[]>("/admin/sites");
  if (!sites.ok) return sites;
  const existing = id ? sites.data?.find((site) => site.id === id) : undefined;
  if (id && !existing) return { ok: false, reason: "notFound" } as const;
  const centralSlug = existing?.slug === "osthelia";
  const errors = validateSite(input, { centralSlug });
  const others = sites.data?.filter((site) => site.id !== id) ?? [];
  if (others.some((site) => site.host === text(input.host).toLowerCase())) errors.host = "alreadyUsed";
  if (!centralSlug && others.some((site) => site.slug === text(input.slug))) errors.slug = "alreadyUsed";
  const failed = invalid(errors);
  if (failed) return failed;
  const body = {
    host: text(input.host),
    slug: centralSlug ? undefined : text(input.slug),
    name: text(input.name),
    home_url: text(input.homeUrl),
    email_from: text(input.emailFrom),
    default_locale: text(input.defaultLocale),
    locales: lines(input.locales),
    allowed_redirect_origins: lines(input.redirectOrigins),
    service_scopes: lines(input.serviceScopes),
    webhook_url: text(input.webhookUrl) || null,
    page_urls: options(input.pageUrls, existing?.page_urls),
    legal_links: options(input.legalLinks, existing?.legal_links),
    email_branding: options(input.branding, existing?.email_branding),
  };
  return id ? call("/admin/sites/update", { id, update: body }) : call("/admin/sites/create", body);
}

export async function rotateServiceKey(id: string): Promise<IdentityResult<string>> {
  const result = await call<{ service_key: string }>("/admin/sites/rotate-service-key", { id: text(id) });
  return result.ok ? { ok: true, data: result.data?.service_key } : result;
}

export async function rotateWebhookSecret(id: string): Promise<IdentityResult<string>> {
  const result = await call<{ webhook_secret: string }>("/admin/sites/rotate-webhook-secret", { id: text(id) });
  return result.ok ? { ok: true, data: result.data?.webhook_secret } : result;
}

// OAuth clients

/** Puts a redirect URI that Osthelia ID refused on its field. */
function onUriField(failure: IdentityFailure): IdentityFailure {
  if (failure.code !== "invalid_redirect_uri") return failure;
  const field = failure.message?.startsWith("post-logout") ? "postLogoutUris" : "redirectUris";
  return { ...failure, errors: { [field]: "invalidRedirectUri" } };
}

export async function saveClient(clientId: string | null, input: ClientInput): Promise<IdentityResult<string>> {
  const failed = invalid(validateClient(input));
  if (failed) return failed;
  const postLogout = lines(input.postLogoutUris);
  const scope = text(input.scope);
  const body = {
    client_name: text(input.name),
    redirect_uris: lines(input.redirectUris),
    skip_consent: input.skipConsent === true,
    enable_end_session: input.endSession === true,
    internal: input.internal,
    open_to_all: input.openToAll,
    allowed_group_ids: input.openToAll ? [] : input.allowedGroupIds,
  };
  if (clientId) {
    // Empty values are sent, so that the server clears them.
    const update = { ...body, post_logout_redirect_uris: postLogout, scope, disabled: input.disabled === true };
    const updated = await call("/admin/oauth-clients/update", { client_id: clientId, update });
    return updated.ok ? { ok: true } : onUriField(updated);
  }
  const created = await call<{ client_secret?: string }>("/admin/oauth-clients/create", {
    ...body,
    ...(postLogout.length ? { post_logout_redirect_uris: postLogout } : {}),
    ...(scope ? { scope } : {}),
    token_endpoint_auth_method: input.authMethod,
  });
  return created.ok ? { ok: true, data: created.data?.client_secret } : onUriField(created);
}

export async function rotateClientSecret(clientId: string): Promise<IdentityResult<string>> {
  const result = await call<{ client_secret?: string }>("/admin/oauth-clients/rotate-secret", { client_id: text(clientId) });
  return result.ok ? { ok: true, data: result.data?.client_secret } : result;
}

export async function deleteClient(clientId: string) {
  return call("/admin/oauth-clients/delete", { client_id: text(clientId) });
}

// Activity

export async function loadActivity(userId: string, before?: string) {
  const search = query({ user_id: text(userId), before: text(before), limit: "50" });
  const result = await identityRequest<AccountActivityPage>(`/admin/activity?${search}`);
  return result.ok ? { ok: true as const, data: result.data } : { ok: false as const, reason: "failed" as const, code: result.code, message: result.message };
}
