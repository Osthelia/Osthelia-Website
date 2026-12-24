import type { OAuthClaimExtensionInput, OAuthProviderExtension, OAuthUserInfoExtensionInput } from "@better-auth/oauth-provider";
import { ErrorCode, type Group, type GroupMember } from "@osthelia/id-contract";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, sensitiveSessionMiddleware } from "better-auth/api";
import { and, asc, count, eq, gt } from "drizzle-orm";
import * as z from "zod";
import type { Db } from "../db/index.ts";
import { group, oauthClient, oauthClientGroup, passkey, session, user, userGroup } from "../db/schema/index.ts";
import { queueGroupsChanged } from "../webhooks/queue.ts";
import { recordActivity } from "./activity.ts";
import { revokeDisallowedTokens } from "./client-access.ts";
import { hasStrongAuth } from "./two-factor.ts";

/** The slugs of the groups a user belongs to. */
export async function groupSlugs(db: Db, userId: string) {
  const rows = await db
    .select({ slug: group.slug })
    .from(userGroup)
    .innerJoin(group, eq(group.id, userGroup.groupId))
    .where(eq(userGroup.userId, userId))
    .orderBy(asc(group.slug));
  return rows.map((row) => row.slug);
}

/**
 * The `groups` claim, for access tokens, ID tokens and the userinfo response of internal clients only. Every other
 * client gets no claim at all, so sites and external apps never learn who is in which group. Group members must sign
 * in with 2FA or a passkey, so the claim is also left out when the session the tokens were issued for didn't, has
 * expired or is not known, or when the account no longer has that factor (the admin API's rule): the tool then sees
 * no groups and refuses access.
 */
export function groupsClaim(db: Db): OAuthProviderExtension {
  const claimFor = async (clientId: string | undefined, userId: string | undefined, sessionId: unknown) => {
    if (!clientId || !userId || typeof sessionId !== "string") return {};
    const [client] = await db.select({ internal: oauthClient.internal }).from(oauthClient).where(eq(oauthClient.clientId, clientId));
    if (!client?.internal) return {};
    const [signedIn] = await db
      .select({ authMethod: session.authMethod })
      .from(session)
      .where(and(eq(session.id, sessionId), eq(session.userId, userId), gt(session.expiresAt, new Date())));
    return signedIn && (await hasStrongAuth(db, userId, signedIn.authMethod)) ? { groups: await groupSlugs(db, userId) } : {};
  };
  const forToken = ({ client, user, sessionId }: OAuthClaimExtensionInput) => claimFor(client.clientId, user?.id, sessionId);
  // The userinfo call may come without the client, but the access token names it and its session.
  const forUserInfo = ({ client, user, jwt }: OAuthUserInfoExtensionInput) =>
    claimFor(client?.clientId ?? (typeof jwt.azp === "string" ? jwt.azp : undefined), user.id, jwt.sid);
  return { claims: { accessToken: forToken, idToken: forToken, userInfo: forUserInfo } };
}

const slug = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9:_-]*$/, "Use lowercase letters, digits, ':', '_' and '-'");
const createInput = z.strictObject({ slug, description: z.string().trim().max(500).nullable().optional() });
const groupInput = z.strictObject({ group_id: z.string().min(1) });
const memberInput = z.strictObject({ group_id: z.string().min(1), user_id: z.string().min(1) });
const noStore = { "cache-control": "private, no-store" };

const noGroup = () => new APIError("NOT_FOUND", { code: ErrorCode.GROUP_NOT_FOUND, message: "Group not found" });

/** The group and member API for Osthelia admins (strong session, central host). */
export function groupsApi(db: Db) {
  // The admin API's guard has already checked the host, the admin role and the sign-in method for every /admin/ route.
  const memberCount = count(userGroup.userId);
  const listGroups = async (id?: string): Promise<Group[]> => {
    const rows = await db
      .select({ id: group.id, slug: group.slug, description: group.description, member_count: memberCount })
      .from(group)
      .leftJoin(userGroup, eq(userGroup.groupId, group.id))
      .where(id === undefined ? undefined : eq(group.id, id))
      .groupBy(group.id)
      .orderBy(asc(group.slug));
    return rows;
  };
  const findGroup = async (id: string) => {
    const [found] = await listGroups(id);
    if (!found) throw noGroup();
    return found;
  };

  return {
    id: "osthelia-groups",
    endpoints: {
      listGroups: createAuthEndpoint("/admin/groups", { method: "GET", use: [sensitiveSessionMiddleware] }, async (ctx) => {
        ctx.setHeader("cache-control", noStore["cache-control"]);
        return ctx.json(await listGroups());
      }),
      createGroup: createAuthEndpoint("/admin/groups/create", { method: "POST", body: createInput, use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const admin = ctx.context.session.user.id;
        const [created] = await db
          .insert(group)
          .values({ slug: ctx.body.slug, description: ctx.body.description ?? null })
          .onConflictDoNothing()
          .returning({ id: group.id });
        if (!created) throw new APIError("CONFLICT", { code: ErrorCode.GROUP_ALREADY_EXISTS, message: "A group with this slug already exists" });
        await recordActivity(db, ctx, "admin.group.created", null, admin);
        ctx.setHeader("cache-control", noStore["cache-control"]);
        ctx.setStatus(201);
        return ctx.json(await findGroup(created.id));
      }),
      deleteGroup: createAuthEndpoint("/admin/groups/delete", { method: "POST", body: groupInput, use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const admin = ctx.context.session.user.id;
        await db.transaction(async (tx) => {
          const [used] = await tx
            .select({ id: oauthClientGroup.clientId })
            .from(oauthClientGroup)
            .where(eq(oauthClientGroup.groupId, ctx.body.group_id))
            .limit(1);
          if (used) throw new APIError("CONFLICT", { code: ErrorCode.GROUP_IN_USE, message: "An OAuth client still allows this group" });
          // Before the delete, which takes the memberships with it.
          const members = await tx.select({ userId: userGroup.userId }).from(userGroup).where(eq(userGroup.groupId, ctx.body.group_id));
          const [deleted] = await tx.delete(group).where(eq(group.id, ctx.body.group_id)).returning({ id: group.id });
          if (!deleted) throw noGroup();
          for (const { userId } of members) await queueGroupsChanged(tx, userId);
        });
        await recordActivity(db, ctx, "admin.group.deleted", null, admin);
        return ctx.json({ status: true });
      }),
      listGroupMembers: createAuthEndpoint("/admin/groups/members", { method: "GET", query: groupInput, use: [sensitiveSessionMiddleware] }, async (ctx) => {
        await findGroup(ctx.query.group_id);
        const rows = await db
          .select({ user_id: userGroup.userId, name: user.name, email: user.email, added_by: userGroup.addedBy, added_at: userGroup.addedAt })
          .from(userGroup)
          .innerJoin(user, eq(user.id, userGroup.userId))
          .where(eq(userGroup.groupId, ctx.query.group_id))
          .orderBy(asc(userGroup.addedAt), asc(userGroup.userId));
        ctx.setHeader("cache-control", noStore["cache-control"]);
        return ctx.json(rows.map((row): GroupMember => ({ ...row, added_at: row.added_at.toISOString() })));
      }),
      addGroupMember: createAuthEndpoint("/admin/groups/add-member", { method: "POST", body: memberInput, use: [sensitiveSessionMiddleware] }, async (ctx) => {
        const admin = ctx.context.session.user.id;
        await findGroup(ctx.body.group_id);
        const [target] = await db
          .select({ id: user.id, twoFactorEnabled: user.twoFactorEnabled, passkeys: count(passkey.id) })
          .from(user)
          .leftJoin(passkey, eq(passkey.userId, user.id))
          .where(eq(user.id, ctx.body.user_id))
          .groupBy(user.id);
        if (!target) throw new APIError("NOT_FOUND", { code: ErrorCode.USER_NOT_FOUND, message: "User not found" });
        // Group members must sign in with 2FA or a passkey, so they need one of them first.
        if (!target.twoFactorEnabled && target.passkeys === 0) {
          throw new APIError("BAD_REQUEST", {
            code: ErrorCode.GROUP_MEMBER_TWO_FACTOR_REQUIRED,
            message: "The user needs 2FA or a passkey to join a group",
          });
        }
        const added = await db
          .insert(userGroup)
          .values({ userId: target.id, groupId: ctx.body.group_id, addedBy: admin })
          .onConflictDoNothing()
          .returning({ userId: userGroup.userId });
        // Adding a member again changes nothing, so it isn't logged again.
        if (added.length > 0) {
          await recordActivity(db, ctx, "admin.group.member_added", target.id, admin);
          await queueGroupsChanged(db, target.id);
        }
        return ctx.json({ status: true });
      }),
      removeGroupMember: createAuthEndpoint(
        "/admin/groups/remove-member",
        { method: "POST", body: memberInput, use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const admin = ctx.context.session.user.id;
          await findGroup(ctx.body.group_id);
          const removed = await db
            .delete(userGroup)
            .where(and(eq(userGroup.groupId, ctx.body.group_id), eq(userGroup.userId, ctx.body.user_id)))
            .returning({ userId: userGroup.userId });
          if (removed.length > 0) {
            await revokeDisallowedTokens(db, { userId: ctx.body.user_id });
            await recordActivity(db, ctx, "admin.group.member_removed", ctx.body.user_id, admin);
            await queueGroupsChanged(db, ctx.body.user_id);
          }
          return ctx.json({ status: true });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
