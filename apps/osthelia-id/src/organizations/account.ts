// What signed in users do to their organizations from the account pages. Members are invited, removed and promoted
// through the organization plugin's own routes.
import { type AccountOrganization, ErrorCode } from "@osthelia/id-contract";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, createAuthMiddleware, sensitiveSessionMiddleware } from "better-auth/api";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import * as z from "zod";
import type { Db } from "../db/index.ts";
import { invitation, member, user } from "../db/schema/index.ts";
import { badInput } from "../profile/account-api.ts";
import { queueMemberEvent, readOrganization } from "./hooks.ts";
import { createRole, deleteRole, renameRole, setMemberRoles, updateOrganization } from "./service.ts";
import { roleIdsInput, roleName, updateInput, userId } from "./validation.ts";

const id = z.string().min(1).max(64);
const editInput = z.strictObject({ id, changes: z.unknown() });
const createRoleInput = z.strictObject({ id, name: roleName });
const renameRoleInput = createRoleInput.extend({ role_id: id });
const deleteRoleInput = z.strictObject({ id, role_id: id });
const memberRolesInput = roleIdsInput.extend({ id, user_id: userId });

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const input = schema.safeParse(body);
  if (!input.success) throw badInput(input.error);
  return input.data;
}

async function requireOwner(db: Db, organizationId: string, currentUserId: string) {
  const [found] = await db
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, organizationId), eq(member.userId, currentUserId)));
  // Organizations of others don't exist for this user.
  if (!found) throw new APIError("NOT_FOUND", { code: ErrorCode.ORGANIZATION_NOT_FOUND, message: "Organization not found" });
  if (found.role !== "owner") throw new APIError("FORBIDDEN", { code: ErrorCode.NOT_ORGANIZATION_OWNER, message: "Only an owner can do this" });
}

async function listOwn(db: Db, currentUserId: string): Promise<AccountOrganization[]> {
  const own = await db
    .select({ organizationId: member.organizationId, role: member.role })
    .from(member)
    .where(eq(member.userId, currentUserId))
    .orderBy(asc(member.createdAt), asc(member.organizationId));
  if (!own.length) return [];
  const ids = own.map(({ organizationId }) => organizationId);
  const people = await db
    .select({ organizationId: member.organizationId, userId: member.userId, memberId: member.id, name: user.name, picture: user.image })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(inArray(member.organizationId, ids));
  const invitations = await db
    .select({ organizationId: invitation.organizationId, id: invitation.id, email: invitation.email })
    .from(invitation)
    .where(and(inArray(invitation.organizationId, ids), eq(invitation.status, "pending"), gt(invitation.expiresAt, new Date())));
  const found = await Promise.all(
    own.map(async ({ organizationId, role }) => {
      const organization = await readOrganization(db, organizationId);
      if (!organization) return null;
      const isOwner = role === "owner";
      return {
        ...organization,
        role: isOwner ? "owner" : "member",
        members: organization.members.map((entry) => {
          const person = people.find((row) => row.organizationId === organizationId && row.userId === entry.user_id)!;
          return { ...entry, member_id: person.memberId, name: person.name, picture: person.picture };
        }),
        // Only owners invite, so only they see who was invited.
        invitations: isOwner ? invitations.filter((row) => row.organizationId === organizationId).map(({ id, email }) => ({ id, email })) : [],
      } satisfies AccountOrganization;
    }),
  );
  return found.filter((entry) => entry !== null);
}

export function organizationAccountApi(db: Db) {
  const post = (path: string, run: (body: unknown, currentUserId: string) => Promise<void>) =>
    createAuthEndpoint(path, { method: "POST", body: z.unknown(), use: [sensitiveSessionMiddleware] }, async (ctx) => {
      await run(ctx.body, ctx.context.session.user.id);
      return ctx.json({ success: true });
    });

  return {
    id: "osthelia-organizations",
    hooks: {
      after: [
        {
          // The plugin runs no organization hook when a member leaves.
          matcher: (ctx) => ctx.path === "/organization/leave",
          handler: createAuthMiddleware(async (ctx) => {
            const left = ctx.context.returned;
            if (!left || left instanceof Error) return;
            const { organizationId, userId: leaver } = left as { organizationId: string; userId: string };
            await queueMemberEvent(db, "organization.member.removed", organizationId, leaver);
          }),
        },
      ],
    },
    endpoints: {
      listOwnOrganizations: createAuthEndpoint("/organizations/mine", { method: "GET", use: [sensitiveSessionMiddleware] }, async (ctx) => {
        ctx.setHeader("cache-control", "private, no-store");
        return ctx.json(await listOwn(db, ctx.context.session.user.id));
      }),
      editOrganization: post("/organizations/update", async (body, currentUserId) => {
        const input = parse(editInput, body);
        await requireOwner(db, input.id, currentUserId);
        // The slug is how sites address the organization, so it isn't changed here.
        await updateOrganization(db, input.id, parse(updateInput, input.changes));
      }),
      createOrganizationRole: post("/organizations/roles/create", async (body, currentUserId) => {
        const input = parse(createRoleInput, body);
        await requireOwner(db, input.id, currentUserId);
        await createRole(db, input.id, input.name);
      }),
      renameOrganizationRole: post("/organizations/roles/rename", async (body, currentUserId) => {
        const input = parse(renameRoleInput, body);
        await requireOwner(db, input.id, currentUserId);
        await renameRole(db, input.id, input.role_id, input.name);
      }),
      deleteOrganizationRole: post("/organizations/roles/delete", async (body, currentUserId) => {
        const input = parse(deleteRoleInput, body);
        await requireOwner(db, input.id, currentUserId);
        await deleteRole(db, input.id, input.role_id);
      }),
      setOrganizationMemberRoles: post("/organizations/members/roles", async (body, currentUserId) => {
        const input = parse(memberRolesInput, body);
        await requireOwner(db, input.id, currentUserId);
        await setMemberRoles(db, input.id, input.user_id, input.role_ids);
      }),
    },
  } satisfies BetterAuthPlugin;
}
