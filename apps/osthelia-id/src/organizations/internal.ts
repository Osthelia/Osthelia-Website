import { randomUUID } from "node:crypto";
import { ErrorCode } from "@osthelia/id-contract";
import { APIError } from "better-auth/api";
import { and, eq, sql } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import * as z from "zod";
import type { Auth } from "../auth/auth.ts";
import { type Db, isUniqueViolation } from "../db/index.ts";
import { accountActivity, member, organization, organizationSite, site, user } from "../db/schema/index.ts";
import { clearOwnerRoles, queueMemberEvent, queueSnapshot, readOrganization, roles, unclaimedScope } from "./hooks.ts";
import {
  addFirstOwner,
  createClaim,
  createRole,
  deleteRole,
  lockOrganization,
  renameRole,
  searchOrganizations,
  setMemberRoles,
  slugTaken,
  updateOrganization,
} from "./service.ts";
import { claimInput, createInput, roleIdsInput, roleNameInput, updateInput, userId } from "./validation.ts";

const addMemberInput = z.strictObject({ user_id: userId, role: z.string() });
const roleInput = z.strictObject({ role: z.string() });
const attachInput = z.strictObject({ user_id: userId });
const claimRequest = claimInput.extend({ user_id: userId });

const invalid = (c: Context, error: z.ZodError) =>
  c.json(
    {
      code: ErrorCode.VALIDATION_ERROR,
      message: error.issues.map(({ path, message }) => (path.length ? `${path.join(".")}: ${message}` : message)).join("; "),
    },
    400,
  );

const invalidRole = (c: Context) => c.json({ code: ErrorCode.INVALID_ROLE, message: "The role must be owner or member" }, 400);
const organizationNotFound = (c: Context) => c.json({ code: ErrorCode.ORGANIZATION_NOT_FOUND, message: "Organization not found" }, 404);
const memberNotFound = (c: Context) => c.json({ code: ErrorCode.MEMBER_NOT_FOUND, message: "The user isn't a member of the organization" }, 404);
const lastOwner = (c: Context) =>
  c.json({ code: ErrorCode.ORGANIZATION_OWNERSHIP_REQUIRED, message: "An organization needs an owner: make another member owner first" }, 409);

const notOwner = (c: Context) => c.json({ code: ErrorCode.NOT_ORGANIZATION_OWNER, message: "The user isn't an owner of the organization" }, 403);
const userNotFound = (c: Context) => c.json({ code: ErrorCode.USER_NOT_FOUND, message: "The user doesn't exist" }, 404);

/** Answers an `APIError` of the service or the plugin with its own code and status. */
function refusal(c: Context, error: unknown, statuses: Partial<Record<string, ContentfulStatusCode>> = {}) {
  if (!(error instanceof APIError)) throw error;
  const code = (error.body as { code?: string } | undefined)?.code;
  return c.json({ code, message: error.message }, statuses[code ?? ""] ?? (error.statusCode as ContentfulStatusCode));
}

// The plugin answers 400 for these; a site gets the usual status for each.
const memberErrorStatus: Partial<Record<string, 404 | 409>> = {
  [ErrorCode.USER_NOT_FOUND]: 404,
  [ErrorCode.ORGANIZATION_NOT_FOUND]: 404,
  [ErrorCode.USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION]: 409,
};

const memberChangeFailure = { organization: organizationNotFound, member: memberNotFound, owner: lastOwner };

type MemberChange = "member_added" | "member_removed" | "member_role_changed";

/** The routes a site calls with its service key. `scoped` checks the key and the scope. */
export function organizationApi(db: Db, auth: Auth, scoped: (scope: string) => MiddlewareHandler) {
  type Env = { Variables: { keyHash: string } };
  const api = new Hono<Env>();

  // The calling site is the one whose key the request carries; `scoped` has checked it.
  async function caller(c: Context<Env>) {
    const [found] = await db
      .select({ id: site.id, scopes: site.serviceScopes })
      .from(site)
      .where(eq(site.serviceKeyHash, c.get("keyHash")));
    return found!;
  }

  const logMemberChange = (tx: Pick<Db, "insert">, c: Context<Env>, change: MemberChange, userId: string, metadata: object) =>
    tx.insert(accountActivity).values({
      type: `admin.organization.${change}`,
      userId,
      actorUserId: null,
      siteId: sql`(SELECT ${site.id} FROM ${site} WHERE ${site.serviceKeyHash} = ${c.get("keyHash")})`,
      metadata,
    });

  const isOn = async (organizationId: string, siteId: string) =>
    (await db.$count(organizationSite, and(eq(organizationSite.organizationId, organizationId), eq(organizationSite.siteId, siteId)))) > 0;

  // A site only reaches the organizations that are on it.
  const onSite: MiddlewareHandler<Env> = async (c, next) => {
    if (!(await isOn(c.req.param("id")!, (await caller(c)).id))) return organizationNotFound(c);
    await next();
  };

  const memberCount = (organizationId: string) => db.$count(member, eq(member.organizationId, organizationId));

  // Locks the organization, so that member changes in it run one after the other and it always keeps an owner.
  async function lockedMember(tx: Pick<Db, "select">, organizationId: string, userId: string) {
    const [found] = await tx.select({ id: organization.id }).from(organization).where(eq(organization.id, organizationId)).for("update");
    if (!found) return "organization" as const;
    const members = await tx.select({ userId: member.userId, role: member.role }).from(member).where(eq(member.organizationId, organizationId));
    const target = members.find((row) => row.userId === userId);
    if (!target) return "member" as const;
    return { role: target.role, owners: members.filter(({ role }) => role === "owner").length };
  }

  const ownerExists = async (id: string) => (await db.$count(user, eq(user.id, id))) > 0;

  // Search among all organizations, to find one before creating or claiming it.
  api.get("/", scoped("organizations:read"), async (c) => {
    const query = z.string().trim().min(2).max(100).safeParse(c.req.query("query"));
    if (!query.success) return invalid(c, query.error);
    return c.json(await searchOrganizations(db, query.data));
  });

  // For a site that still only knows an organization by the number it had before IDs became UUIDs.
  api.get("/legacy/:number", scoped("organizations:read"), async (c) => {
    const [found] = await db
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.legacyId, c.req.param("number")));
    if (!found || !(await isOn(found.id, (await caller(c)).id))) return organizationNotFound(c);
    return c.json(await readOrganization(db, found.id));
  });

  api.get("/:id", scoped("organizations:read"), onSite, async (c) => c.json(await readOrganization(db, c.req.param("id"))));

  api.post("/", scoped("organizations:create"), async (c) => {
    const input = createInput.safeParse(await c.req.json().catch(() => undefined));
    if (!input.success) return invalid(c, input.error);
    const { owner_user_id: ownerId, logo_light: logoLight, ...rest } = input.data;
    const calling = await caller(c);
    if (ownerId === undefined && !calling.scopes.includes(unclaimedScope)) {
      return c.json({ code: ErrorCode.MISSING_SCOPE, message: `The service key needs ${unclaimedScope}` }, 403);
    }
    if (ownerId !== undefined && !(await ownerExists(ownerId))) return userNotFound(c);
    let id: string;
    try {
      if (ownerId === undefined) {
        id = randomUUID();
        await db.insert(organization).values({ id, ...rest, logoLight, createdAt: new Date() });
      } else {
        // With a user ID and no session, the plugin treats this as a server call: the user becomes the owner.
        id = (await auth.api.createOrganization({ body: { ...rest, logoLight, userId: ownerId } }))!.id;
      }
    } catch (error) {
      if (isUniqueViolation(error) || (error instanceof APIError && error.body?.code === ErrorCode.ORGANIZATION_ALREADY_EXISTS)) {
        return refusal(c, slugTaken());
      }
      return refusal(c, error);
    }
    // Not on any site until now, so nothing was sent yet.
    await db.insert(organizationSite).values({ organizationId: id, siteId: calling.id });
    await queueSnapshot(db, "organization.created", id);
    return c.json(await readOrganization(db, id), 201);
  });

  // Puts an existing organization on the calling site, at the request of one of its owners.
  api.post("/:id/sites", scoped("organizations:create"), async (c) => {
    const input = attachInput.safeParse(await c.req.json().catch(() => undefined));
    if (!input.success) return invalid(c, input.error);
    const id = c.req.param("id");
    const found = await readOrganization(db, id);
    if (!found) return organizationNotFound(c);
    if (!found.members.some((row) => row.user_id === input.data.user_id && row.role === "owner")) return notOwner(c);
    const calling = await caller(c);
    const [added] = await db.insert(organizationSite).values({ organizationId: id, siteId: calling.id }).onConflictDoNothing().returning();
    if (added) await queueSnapshot(db, "organization.created", id, [calling.id]);
    return c.json(found);
  });

  // Removes the organization from the calling site. It is deleted when that was its only site.
  api.delete("/:id", scoped("organizations:delete"), onSite, async (c) => {
    const id = c.req.param("id");
    const calling = await caller(c);
    const deleted = await db.transaction(async (tx) => {
      await lockOrganization(tx, id);
      await tx.delete(organizationSite).where(and(eq(organizationSite.organizationId, id), eq(organizationSite.siteId, calling.id)));
      if (await tx.$count(organizationSite, eq(organizationSite.organizationId, id))) return false;
      await tx.delete(organization).where(eq(organization.id, id));
      return true;
    });
    return c.json({ deleted });
  });

  api.post("/:id/claims", scoped("organizations:create"), async (c) => {
    const input = claimRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!input.success) return invalid(c, input.error);
    if (!(await ownerExists(input.data.user_id))) return userNotFound(c);
    try {
      await createClaim(db, {
        organizationId: c.req.param("id"),
        userId: input.data.user_id,
        siteId: (await caller(c)).id,
        proofUrl: input.data.proof_url,
        message: input.data.message,
      });
    } catch (error) {
      return refusal(c, error);
    }
    return c.json({ success: true }, 201);
  });

  // Edits are made on the sites and sent here, the logo included.
  api.patch("/:id", scoped("organizations:update"), onSite, async (c) => {
    const input = updateInput.safeParse(await c.req.json().catch(() => undefined));
    if (!input.success) return invalid(c, input.error);
    const id = c.req.param("id");
    try {
      await updateOrganization(db, id, input.data);
    } catch (error) {
      return refusal(c, error);
    }
    return c.json(await readOrganization(db, id));
  });

  api.post("/:id/roles", scoped("organizations:members"), onSite, async (c) => {
    const input = roleNameInput.safeParse(await c.req.json().catch(() => undefined));
    if (!input.success) return invalid(c, input.error);
    const id = c.req.param("id");
    try {
      await createRole(db, id, input.data.name);
    } catch (error) {
      return refusal(c, error);
    }
    return c.json(await readOrganization(db, id), 201);
  });

  api.patch("/:id/roles/:roleId", scoped("organizations:members"), onSite, async (c) => {
    const input = roleNameInput.safeParse(await c.req.json().catch(() => undefined));
    if (!input.success) return invalid(c, input.error);
    const id = c.req.param("id");
    try {
      await renameRole(db, id, c.req.param("roleId"), input.data.name);
    } catch (error) {
      return refusal(c, error);
    }
    return c.json(await readOrganization(db, id));
  });

  api.delete("/:id/roles/:roleId", scoped("organizations:members"), onSite, async (c) => {
    const id = c.req.param("id");
    try {
      await deleteRole(db, id, c.req.param("roleId"));
    } catch (error) {
      return refusal(c, error);
    }
    return c.json(await readOrganization(db, id));
  });

  api.put("/:id/members/:userId/roles", scoped("organizations:members"), onSite, async (c) => {
    const input = roleIdsInput.safeParse(await c.req.json().catch(() => undefined));
    if (!input.success) return invalid(c, input.error);
    const changed = userId.safeParse(c.req.param("userId"));
    if (!changed.success) return memberNotFound(c);
    const id = c.req.param("id");
    try {
      await setMemberRoles(db, id, changed.data, input.data.role_ids);
    } catch (error) {
      return refusal(c, error);
    }
    return c.json(await readOrganization(db, id));
  });

  // Members are keyed by user ID: sites don't know the member rows. Each answer is the organization with its members.
  api.post("/:id/members", scoped("organizations:members"), onSite, async (c) => {
    const input = addMemberInput.safeParse(await c.req.json().catch(() => undefined));
    if (!input.success) return invalid(c, input.error);
    const { user_id: added, role } = input.data;
    if (!roles.includes(role)) return invalidRole(c);
    const id = c.req.param("id");
    try {
      // Without members, only the site that keeps such organizations can give the first owner.
      if ((await memberCount(id)) === 0) {
        if (role !== "owner") return lastOwner(c);
        if (!(await caller(c)).scopes.includes(unclaimedScope)) return organizationNotFound(c);
        if (!(await ownerExists(added))) return userNotFound(c);
        await db.transaction((tx) => addFirstOwner(tx, id, added));
      } else {
        // Through the plugin, so its checks and the member webhook run as for its own routes.
        await auth.api.addMember({ body: { organizationId: id, userId: added, role: role as "member" } });
      }
    } catch (error) {
      // The plugin's own check misses a second request that adds the same user at the same time.
      if (isUniqueViolation(error, "member_organization_user_idx")) {
        return c.json({ code: ErrorCode.USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION, message: "The user is already a member" }, 409);
      }
      return refusal(c, error, memberErrorStatus);
    }
    await logMemberChange(db, c, "member_added", added, { organization_id: id, role });
    return c.json(await readOrganization(db, id), 201);
  });

  api.delete("/:id/members/:userId", scoped("organizations:members"), onSite, async (c) => {
    const id = c.req.param("id");
    const removed = userId.safeParse(c.req.param("userId"));
    if (!removed.success) return memberNotFound(c);
    const result = await db.transaction(async (tx) => {
      const found = await lockedMember(tx, id, removed.data);
      if (typeof found === "string") return found;
      if (found.role === "owner" && found.owners <= 1) return "owner" as const;
      await tx.delete(member).where(and(eq(member.organizationId, id), eq(member.userId, removed.data)));
      await logMemberChange(tx, c, "member_removed", removed.data, { organization_id: id });
      await queueMemberEvent(tx, "organization.member.removed", id, removed.data);
    });
    if (result) return memberChangeFailure[result](c);
    return c.json(await readOrganization(db, id));
  });

  api.patch("/:id/members/:userId", scoped("organizations:members"), onSite, async (c) => {
    const input = roleInput.safeParse(await c.req.json().catch(() => undefined));
    if (!input.success) return invalid(c, input.error);
    const { role } = input.data;
    if (!roles.includes(role)) return invalidRole(c);
    const id = c.req.param("id");
    const changed = userId.safeParse(c.req.param("userId"));
    if (!changed.success) return memberNotFound(c);
    const result = await db.transaction(async (tx) => {
      const found = await lockedMember(tx, id, changed.data);
      if (typeof found === "string") return found;
      // Already in that role: nothing changes, so nothing is logged or sent.
      if (found.role === role) return;
      if (found.role === "owner" && found.owners <= 1) return "owner" as const;
      await tx
        .update(member)
        .set({ role })
        .where(and(eq(member.organizationId, id), eq(member.userId, changed.data)));
      await clearOwnerRoles(tx, id);
      await logMemberChange(tx, c, "member_role_changed", changed.data, { organization_id: id, role });
      await queueMemberEvent(tx, "organization.member.role_changed", id, changed.data);
    });
    if (result) return memberChangeFailure[result](c);
    return c.json(await readOrganization(db, id));
  });

  return api;
}
