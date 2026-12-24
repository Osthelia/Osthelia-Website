// What both the sites and the account pages do to organizations.
import { ErrorCode, type OrganizationSummary } from "@osthelia/id-contract";
import { APIError } from "better-auth/api";
import { and, asc, eq, exists, ilike, inArray, or, sql } from "drizzle-orm";
import type * as z from "zod";
import { type Db, isUniqueViolation, type Transaction } from "../db/index.ts";
import { member, organization, organizationClaim, organizationMemberRole, organizationRole } from "../db/schema/index.ts";
import { queueMemberEvent, queueSnapshot } from "./hooks.ts";
import type { updateInput } from "./validation.ts";

/** How many custom roles one organization can have. */
export const maxRoles = 50;

const fail = (status: "NOT_FOUND" | "CONFLICT" | "BAD_REQUEST", code: ErrorCode, message: string) => new APIError(status, { code, message });
const notFound = () => fail("NOT_FOUND", ErrorCode.ORGANIZATION_NOT_FOUND, "Organization not found");
const roleNotFound = () => fail("NOT_FOUND", ErrorCode.ROLE_NOT_FOUND, "Role not found");
const roleNameTaken = () => fail("CONFLICT", ErrorCode.ROLE_NAME_IS_ALREADY_TAKEN, "The role name is already taken");
export const slugTaken = () => fail("CONFLICT", ErrorCode.ORGANIZATION_SLUG_ALREADY_TAKEN, "The slug is already taken");

/** Locks the organization, so that changes to its members and roles run one after the other. */
export async function lockOrganization(tx: Pick<Db, "select">, id: string) {
  const [found] = await tx.select({ id: organization.id }).from(organization).where(eq(organization.id, id)).for("update");
  if (!found) throw notFound();
}

export async function updateOrganization(db: Db, id: string, { logo_light: logoLight, ...rest }: z.infer<typeof updateInput>) {
  try {
    await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(organization)
        .set({ ...rest, ...(logoLight !== undefined && { logoLight }) })
        .where(eq(organization.id, id))
        .returning({ id: organization.id });
      if (!updated) throw notFound();
      await queueSnapshot(tx, "organization.updated", id);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw slugTaken();
    throw error;
  }
}

export async function createRole(db: Db, organizationId: string, name: string) {
  try {
    return await db.transaction(async (tx) => {
      await lockOrganization(tx, organizationId);
      if ((await tx.$count(organizationRole, eq(organizationRole.organizationId, organizationId))) >= maxRoles) {
        throw fail("BAD_REQUEST", ErrorCode.TOO_MANY_ROLES, "The organization has too many roles");
      }
      const [role] = await tx.insert(organizationRole).values({ organizationId, name }).returning({ id: organizationRole.id, name: organizationRole.name });
      await queueSnapshot(tx, "organization.updated", organizationId);
      return role!;
    });
  } catch (error) {
    if (isUniqueViolation(error, "organization_role_name_idx")) throw roleNameTaken();
    throw error;
  }
}

const roleIn = (organizationId: string, roleId: string) => and(eq(organizationRole.id, roleId), eq(organizationRole.organizationId, organizationId));

export async function renameRole(db: Db, organizationId: string, roleId: string, name: string) {
  try {
    await db.transaction(async (tx) => {
      const [renamed] = await tx.update(organizationRole).set({ name }).where(roleIn(organizationId, roleId)).returning({ id: organizationRole.id });
      if (!renamed) throw roleNotFound();
      await queueSnapshot(tx, "organization.updated", organizationId);
    });
  } catch (error) {
    if (isUniqueViolation(error, "organization_role_name_idx")) throw roleNameTaken();
    throw error;
  }
}

export async function deleteRole(db: Db, organizationId: string, roleId: string) {
  await db.transaction(async (tx) => {
    const [deleted] = await tx.delete(organizationRole).where(roleIn(organizationId, roleId)).returning({ id: organizationRole.id });
    if (!deleted) throw roleNotFound();
    await queueSnapshot(tx, "organization.updated", organizationId);
  });
}

/** Replaces the roles a member holds. */
export async function setMemberRoles(db: Db, organizationId: string, userId: string, roleIds: string[]) {
  const wanted = [...new Set(roleIds)];
  await db.transaction(async (tx) => {
    await lockOrganization(tx, organizationId);
    const [target] = await tx
      .select({ id: member.id, role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId)));
    if (!target) throw fail("NOT_FOUND", ErrorCode.MEMBER_NOT_FOUND, "The user isn't a member of the organization");
    if (target.role === "owner" && wanted.length) throw fail("BAD_REQUEST", ErrorCode.INVALID_ROLE, "Owners hold no roles");
    if (wanted.length) {
      const known = await tx.$count(organizationRole, and(eq(organizationRole.organizationId, organizationId), inArray(organizationRole.id, wanted)));
      if (known !== wanted.length) throw roleNotFound();
    }
    await tx.delete(organizationMemberRole).where(eq(organizationMemberRole.memberId, target.id));
    if (wanted.length) await tx.insert(organizationMemberRole).values(wanted.map((roleId) => ({ memberId: target.id, roleId })));
    await queueSnapshot(tx, "organization.updated", organizationId);
  });
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (character) => `\\${character}`);

export async function searchOrganizations(db: Db, query: string): Promise<OrganizationSummary[]> {
  const pattern = `%${escapeLike(query)}%`;
  return db
    .select({
      id: organization.id,
      slug: organization.slug,
      name: organization.name,
      logo: organization.logo,
      claimed: sql<boolean>`${exists(
        db
          .select({ one: sql`1` })
          .from(member)
          .where(eq(member.organizationId, organization.id)),
      )}`,
    })
    .from(organization)
    .where(or(ilike(organization.name, pattern), ilike(organization.slug, pattern)))
    .orderBy(asc(organization.name), asc(organization.id))
    .limit(20);
}

const alreadyClaimed = () => fail("CONFLICT", ErrorCode.ORGANIZATION_ALREADY_CLAIMED, "The organization already has an owner");

export async function createClaim(db: Db, claim: { organizationId: string; userId: string; siteId: string | null; proofUrl: string; message?: string }) {
  try {
    await db.transaction(async (tx) => {
      await lockOrganization(tx, claim.organizationId);
      if (await tx.$count(member, eq(member.organizationId, claim.organizationId))) throw alreadyClaimed();
      await tx.insert(organizationClaim).values(claim);
    });
  } catch (error) {
    if (isUniqueViolation(error, "organization_claim_pending_idx")) {
      throw fail("CONFLICT", ErrorCode.ORGANIZATION_CLAIM_ALREADY_PENDING, "This claim is already waiting for a decision");
    }
    throw error;
  }
}

/** Approving makes the claimant the owner and refuses the other claims of the organization. */
export async function decideClaim(tx: Transaction, claimId: string, approve: boolean, decidedBy: string) {
  const pending = and(eq(organizationClaim.id, claimId), eq(organizationClaim.status, "pending"));
  const [found] = await tx.select({ organizationId: organizationClaim.organizationId }).from(organizationClaim).where(pending);
  const missing = () => fail("NOT_FOUND", ErrorCode.NOT_FOUND, "No pending claim with this ID");
  if (!found) throw missing();
  // The organization first, like every other change to its members.
  await lockOrganization(tx, found.organizationId);
  const [claim] = await tx
    .update(organizationClaim)
    .set({ status: approve ? "approved" : "rejected", decidedBy, decidedAt: new Date() })
    .where(pending)
    .returning();
  if (!claim) throw missing();
  if (!approve) return claim;
  if (await tx.$count(member, eq(member.organizationId, claim.organizationId))) throw alreadyClaimed();
  await tx
    .update(organizationClaim)
    .set({ status: "rejected", decidedBy, decidedAt: new Date() })
    .where(and(eq(organizationClaim.organizationId, claim.organizationId), eq(organizationClaim.status, "pending")));
  return claim;
}

/** Adds the first owner of an organization nobody belongs to. */
export async function addFirstOwner(tx: Transaction, organizationId: string, userId: string) {
  await lockOrganization(tx, organizationId);
  if (await tx.$count(member, eq(member.organizationId, organizationId))) throw alreadyClaimed();
  await tx.insert(member).values({ id: crypto.randomUUID(), organizationId, userId, role: "owner", createdAt: new Date() });
  await queueMemberEvent(tx, "organization.member.added", organizationId, userId);
}
