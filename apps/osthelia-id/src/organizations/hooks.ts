import { AsyncLocalStorage } from "node:async_hooks";
import { ErrorCode, type Organization, type OrganizationRole, type SocialLink } from "@osthelia/id-contract";
import { APIError } from "better-auth/api";
import type { OrganizationOptions } from "better-auth/plugins";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { member, organization } from "../db/schema/index.ts";
import { queueOrganizationEvent } from "../webhooks/queue.ts";

type Hooks = NonNullable<OrganizationOptions["organizationHooks"]>;

export const roles: readonly string[] = ["owner", "member"] satisfies OrganizationRole[];

/** The role column is free text and the plugin also takes lists and custom names. Only `owner` and `member` exist here. */
function checkRole(role: unknown) {
  if (typeof role !== "string" || !roles.includes(role)) {
    throw new APIError("BAD_REQUEST", { code: ErrorCode.INVALID_ROLE, message: "The role must be owner or member" });
  }
}

/** The organization as sent to sites, with its members, or null when it no longer exists. */
export async function readOrganization(db: Pick<Db, "select">, id: string): Promise<Organization | null> {
  const [row] = await db.select().from(organization).where(eq(organization.id, id));
  if (!row) return null;
  const members = await db
    .select({ userId: member.userId, role: member.role })
    .from(member)
    .where(eq(member.organizationId, id))
    .orderBy(asc(member.createdAt), asc(member.userId));
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    logo: row.logo,
    bio: row.bio,
    socials: Array.isArray(row.socials) ? (row.socials as SocialLink[]) : [],
    country_code: row.countryCode,
    secondary_country_code: row.secondaryCountryCode,
    members: members.map(({ userId, role }) => ({ user_id: userId, role: role as OrganizationRole })),
  };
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

const givenId = new AsyncLocalStorage<string>();

/**
 * Runs `create` so that an organization created inside it gets `id` instead of the next number.
 * Only for imports; no API route offers it.
 */
export const withOrganizationId = <T>(id: string, create: () => Promise<T>): Promise<T> => givenId.run(id, create);

/** Rejects other roles and queues the organization events for every site. */
export function organizationHooks(db: Db): Hooks {
  async function queueSnapshot(type: "organization.created" | "organization.updated", id: string) {
    const snapshot = await readOrganization(db, id);
    if (snapshot) await queueOrganizationEvent(db, { type, data: { organization: snapshot } });
  }

  return {
    beforeCreateOrganization: async () => {
      const id = givenId.getStore();
      return id === undefined ? undefined : { data: { id } };
    },
    beforeAddMember: async ({ member: added }) => checkRole(added.role),
    beforeUpdateMemberRole: async ({ newRole }) => checkRole(newRole),
    beforeCreateInvitation: async ({ invitation }) => checkRole(invitation.role),
    afterCreateOrganization: ({ organization: created }) => queueSnapshot("organization.created", created.id),
    afterUpdateOrganization: async ({ organization: updated }) => {
      if (updated) await queueSnapshot("organization.updated", updated.id);
    },
    afterDeleteOrganization: ({ organization: deleted }) => queueOrganizationEvent(db, { type: "organization.deleted", data: { organization_id: deleted.id } }),
    afterAddMember: ({ member: added }) => queueMemberEvent(db, "organization.member.added", added.organizationId, added.userId),
    afterRemoveMember: ({ member: removed }) => queueMemberEvent(db, "organization.member.removed", removed.organizationId, removed.userId),
    afterUpdateMemberRole: ({ member: changed }) => queueMemberEvent(db, "organization.member.role_changed", changed.organizationId, changed.userId),
  };
}

type DeletionDb = Pick<Db, "select" | "insert" | "delete">;

/**
 * Takes a user out of every organization before the account is deleted. An organization the user alone owns
 * but shares with other members blocks the deletion until ownership is handed over. One the user is the only
 * member of is deleted with the account.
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
    await queueMemberEvent(db, "organization.member.removed", organizationId, userId);
    if (others.get(organizationId)!.members === 0) {
      await db.delete(organization).where(eq(organization.id, organizationId));
      await queueOrganizationEvent(db, { type: "organization.deleted", data: { organization_id: organizationId } });
    }
  }
}
