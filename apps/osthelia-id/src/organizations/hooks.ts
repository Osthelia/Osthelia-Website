import { ErrorCode, type Organization, type OrganizationRole, type SocialLink } from "@osthelia/id-contract";
import { APIError } from "better-auth/api";
import type { OrganizationOptions } from "better-auth/plugins";
import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { member, organization, organizationMemberRole, organizationRole, organizationSite, site } from "../db/schema/index.ts";
import { queueOrganizationEvent } from "../webhooks/queue.ts";

type Hooks = NonNullable<OrganizationOptions["organizationHooks"]>;

export const roles: readonly string[] = ["owner", "member"] satisfies OrganizationRole[];

/** The service scope of a site that lists organizations without owner, and keeps them when their last owner leaves. */
export const unclaimedScope = "organizations:unclaimed";

/** The role column is free text and the plugin also takes lists and custom names. Only `owner` and `member` exist here. */
function checkRole(role: unknown) {
  if (typeof role !== "string" || !roles.includes(role)) {
    throw new APIError("BAD_REQUEST", { code: ErrorCode.INVALID_ROLE, message: "The role must be owner or member" });
  }
}

/** The organization as sent to sites, with its roles and members, or null when it no longer exists. */
export async function readOrganization(db: Pick<Db, "select">, id: string): Promise<Organization | null> {
  const [row] = await db.select().from(organization).where(eq(organization.id, id));
  if (!row) return null;
  const members = await db
    .select({ id: member.id, userId: member.userId, role: member.role })
    .from(member)
    .where(eq(member.organizationId, id))
    .orderBy(asc(member.createdAt), asc(member.userId));
  const shared = await db
    .select({ id: organizationRole.id, name: organizationRole.name })
    .from(organizationRole)
    .where(eq(organizationRole.organizationId, id))
    .orderBy(asc(organizationRole.createdAt), asc(organizationRole.name));
  const held = await db
    .select({ memberId: organizationMemberRole.memberId, roleId: organizationMemberRole.roleId })
    .from(organizationMemberRole)
    .innerJoin(member, eq(member.id, organizationMemberRole.memberId))
    .where(eq(member.organizationId, id))
    .orderBy(asc(organizationMemberRole.roleId));
  return {
    id: row.id,
    legacy_id: row.legacyId,
    slug: row.slug,
    name: row.name,
    logo: row.logo,
    logo_light: row.logoLight,
    socials: Array.isArray(row.socials) ? (row.socials as SocialLink[]) : [],
    roles: shared,
    members: members.map(({ id: memberId, userId, role }) => ({
      user_id: userId,
      role: role as OrganizationRole,
      role_ids: held.filter((entry) => entry.memberId === memberId).map((entry) => entry.roleId),
    })),
  };
}

/** Queues an event with the organization as it is now. */
export async function queueSnapshot(db: Pick<Db, "select" | "insert">, type: "organization.created" | "organization.updated", id: string, only?: string[]) {
  const snapshot = await readOrganization(db, id);
  if (snapshot) await queueOrganizationEvent(db, { type, data: { organization: snapshot } }, only);
}

/** Queues a member event with the organization as it is now. */
export async function queueMemberEvent(
  db: Pick<Db, "select" | "insert">,
  type: `organization.member.${"added" | "removed" | "role_changed"}`,
  organizationId: string,
  userId: string,
) {
  const snapshot = await readOrganization(db, organizationId);
  if (snapshot) await queueOrganizationEvent(db, { type, data: { organization: snapshot, user_id: userId } });
}

/** Tells the sites of a deleted organization, then forgets them. */
export async function announceDeletion(db: Pick<Db, "select" | "insert" | "delete">, organizationId: string) {
  await queueOrganizationEvent(db, { type: "organization.deleted", data: { organization_id: organizationId } });
  await db.delete(organizationSite).where(eq(organizationSite.organizationId, organizationId));
}

/** An owner can do everything, so holds no roles. */
export async function clearOwnerRoles(db: Pick<Db, "select" | "delete">, organizationId: string) {
  const owners = db
    .select({ id: member.id })
    .from(member)
    .where(and(eq(member.organizationId, organizationId), eq(member.role, "owner")));
  await db.delete(organizationMemberRole).where(inArray(organizationMemberRole.memberId, owners));
}

/** Rejects other roles and queues the organization events for the sites of the organization. */
export function organizationHooks(db: Db): Hooks {
  return {
    beforeAddMember: async ({ member: added }) => checkRole(added.role),
    beforeUpdateMemberRole: async ({ newRole }) => checkRole(newRole),
    beforeCreateInvitation: async ({ invitation }) => checkRole(invitation.role),
    afterAddMember: ({ member: added }) => queueMemberEvent(db, "organization.member.added", added.organizationId, added.userId),
    // Accepting an invitation adds the member without running `afterAddMember`.
    afterAcceptInvitation: ({ member: added }) => queueMemberEvent(db, "organization.member.added", added.organizationId, added.userId),
    afterRemoveMember: ({ member: removed }) => queueMemberEvent(db, "organization.member.removed", removed.organizationId, removed.userId),
    afterUpdateMemberRole: async ({ member: changed }) => {
      await clearOwnerRoles(db, changed.organizationId);
      await queueMemberEvent(db, "organization.member.role_changed", changed.organizationId, changed.userId);
    },
  };
}

/** Removes the organization from the sites that don't keep organizations without owner. False when none does. */
async function leaveToKeepers(db: Pick<Db, "select" | "insert" | "delete">, organizationId: string) {
  const attached = await db
    .select({ siteId: site.id, keeps: sql<boolean>`coalesce(${unclaimedScope} = ANY(${site.serviceScopes}), false)` })
    .from(organizationSite)
    .innerJoin(site, eq(site.id, organizationSite.siteId))
    .where(eq(organizationSite.organizationId, organizationId));
  const keepers = attached.filter(({ keeps }) => keeps).map(({ siteId }) => siteId);
  if (!keepers.length) return false;
  const others = attached.filter(({ keeps }) => !keeps).map(({ siteId }) => siteId);
  if (others.length) {
    await queueOrganizationEvent(db, { type: "organization.deleted", data: { organization_id: organizationId } }, others);
    await db.delete(organizationSite).where(and(eq(organizationSite.organizationId, organizationId), notInArray(organizationSite.siteId, keepers)));
  }
  return true;
}

type DeletionDb = Pick<Db, "select" | "insert" | "delete">;

/**
 * Takes a user out of every organization before the account is deleted. An organization the user alone owns
 * but shares with other members blocks the deletion until ownership is handed over. One the user is the only
 * member of is deleted with the account, unless one of its sites keeps it without owner.
 */
export async function leaveOrganizations(db: DeletionDb, userId: string) {
  const own = () => db.select({ organizationId: member.organizationId, role: member.role }).from(member).where(eq(member.userId, userId));
  // Locks the organizations, in a stable order, so that concurrent member changes can't leave one without an owner.
  const ids = (await own()).map(({ organizationId }) => organizationId);
  if (ids.length) await db.select({ id: organization.id }).from(organization).where(inArray(organization.id, ids)).orderBy(asc(organization.id)).for("update");
  const memberships = await own();
  const others = new Map<string, { members: number; owners: number }>();
  for (const { organizationId } of memberships) {
    const rest = await db.select({ role: member.role }).from(member).where(eq(member.organizationId, organizationId));
    const owners = rest.filter(({ role }) => role === "owner").length;
    others.set(organizationId, { members: rest.length - 1, owners });
  }
  for (const { organizationId, role } of memberships) {
    const { members, owners } = others.get(organizationId)!;
    if (role === "owner" && owners === 1 && members > 0) {
      throw new APIError("CONFLICT", {
        code: ErrorCode.ORGANIZATION_OWNERSHIP_REQUIRED,
        message: "Hand over the ownership of your organizations before deleting your account",
      });
    }
  }
  for (const { organizationId } of memberships) {
    await db.delete(member).where(and(eq(member.organizationId, organizationId), eq(member.userId, userId)));
    const empty = others.get(organizationId)!.members === 0;
    const kept = empty && (await leaveToKeepers(db, organizationId));
    await queueMemberEvent(db, "organization.member.removed", organizationId, userId);
    if (empty && !kept) {
      await db.delete(organization).where(eq(organization.id, organizationId));
      await announceDeletion(db, organizationId);
    }
  }
}
