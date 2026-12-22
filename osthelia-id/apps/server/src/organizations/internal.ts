import { ErrorCode } from "@osthelia/id-contract";
import { APIError } from "better-auth/api";
import { and, eq, sql } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import * as z from "zod";
import type { Auth } from "../auth/auth.ts";
import { type Db, isUniqueViolation } from "../db/index.ts";
import { accountActivity, member, organization, site, user } from "../db/schema/index.ts";
import { queueOrganizationEvent } from "../webhooks/queue.ts";
import { queueMemberEvent, readOrganization, roles } from "./hooks.ts";

const text = (maximum: number) =>
  z
    .string()
    .trim()
    .max(maximum)
    .refine((value) => !value.includes("\0"));
const logo = z
  .string()
  .max(2048)
  .refine((value) => {
    try {
      return new URL(value).protocol === "https:";
    } catch {
      return false;
    }
  }, "The logo must be an https link");
// Two letters (ISO 3166-1 alpha-2) or three: alpha-3 and codes like INT or ENG.
const country = z.string().regex(/^[A-Z]{2,3}$/, "Use a two- or three-letter country code");
const socials = z.array(z.strictObject({ platform: text(32).min(1), handle: text(256).min(1) })).max(20);

const fields = {
  name: text(255).min(1),
  slug: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens")
    .max(64),
  logo: logo.nullable(),
  bio: text(2000).nullable(),
  socials,
  country_code: country.nullable(),
  secondary_country_code: country.nullable(),
};

const createInput = z.strictObject({
  name: fields.name,
  slug: fields.slug,
  owner_user_id: z.guid().transform((id) => id.toLowerCase()),
  logo: logo.optional(),
  bio: text(2000).optional(),
  socials: socials.optional(),
  country_code: country.optional(),
  secondary_country_code: country.optional(),
});

const updateInput = z
  .strictObject({ ...fields })
  .partial()
  .refine((body) => Object.keys(body).length > 0, "Provide at least one field");

const userId = z.guid().transform((id) => id.toLowerCase());
const addMemberInput = z.strictObject({ user_id: userId, role: z.string() });
const roleInput = z.strictObject({ role: z.string() });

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
  const api = new Hono<{ Variables: { keyHash: string } }>();

  // The calling site is the one whose key the request carries; `scoped` has checked it.
  const logMemberChange = (tx: Pick<Db, "insert">, c: Context<{ Variables: { keyHash: string } }>, change: MemberChange, userId: string, metadata: object) =>
    tx.insert(accountActivity).values({
      type: `admin.organization.${change}`,
      userId,
      actorUserId: null,
      siteId: sql`(SELECT ${site.id} FROM ${site} WHERE ${site.serviceKeyHash} = ${c.get("keyHash")})`,
      metadata,
    });

  // Locks the organization, so that member changes in it run one after the other and it always keeps an owner.
  async function lockedMember(tx: Pick<Db, "select">, organizationId: string, userId: string) {
    const [found] = await tx.select({ id: organization.id }).from(organization).where(eq(organization.id, organizationId)).for("update");
    if (!found) return "organization" as const;
    const members = await tx.select({ userId: member.userId, role: member.role }).from(member).where(eq(member.organizationId, organizationId));
    const target = members.find((row) => row.userId === userId);
    if (!target) return "member" as const;
    return { role: target.role, owners: members.filter(({ role }) => role === "owner").length };
  }

  api.post("/", scoped("organizations:create"), async (c) => {
    const input = createInput.safeParse(await c.req.json().catch(() => undefined));
    if (!input.success) return invalid(c, input.error);
    const { owner_user_id: userId, country_code: countryCode, secondary_country_code: secondaryCountryCode, ...rest } = input.data;
    const [owner] = await db.select({ id: user.id }).from(user).where(eq(user.id, userId));
    if (!owner) return c.json({ code: ErrorCode.USER_NOT_FOUND, message: "The owner doesn't exist" }, 404);
    try {
      // With a user ID and no session, the plugin treats this as a server call: the user becomes the owner.
      const created = await auth.api.createOrganization({ body: { ...rest, userId, countryCode, secondaryCountryCode } });
      return c.json(await readOrganization(db, created!.id), 201);
    } catch (error) {
      if (!(error instanceof APIError)) throw error;
      const code = (error.body as { code?: string } | undefined)?.code;
      const slugTaken = code === ErrorCode.ORGANIZATION_ALREADY_EXISTS;
      return c.json(
        { code: slugTaken ? ErrorCode.ORGANIZATION_SLUG_ALREADY_TAKEN : code, message: error.message },
        slugTaken ? 409 : (error.statusCode as 400),
      );
    }
  });

  // Edits are made on the sites and sent here, the logo included.
  api.patch("/:id", scoped("organizations:update"), async (c) => {
    const input = updateInput.safeParse(await c.req.json().catch(() => undefined));
    if (!input.success) return invalid(c, input.error);
    const id = c.req.param("id");
    const { country_code: countryCode, secondary_country_code: secondaryCountryCode, ...rest } = input.data;
    const patch = {
      ...rest,
      ...(countryCode !== undefined && { countryCode }),
      ...(secondaryCountryCode !== undefined && { secondaryCountryCode }),
    };
    try {
      const [updated] = await db.update(organization).set(patch).where(eq(organization.id, id)).returning({ id: organization.id });
      if (!updated) return organizationNotFound(c);
    } catch (error) {
      if (isUniqueViolation(error)) {
        return c.json({ code: ErrorCode.ORGANIZATION_SLUG_ALREADY_TAKEN, message: "The slug is already taken" }, 409);
      }
      throw error;
    }
    const snapshot = await readOrganization(db, id);
    await queueOrganizationEvent(db, { type: "organization.updated", data: { organization: snapshot! } });
    return c.json(snapshot);
  });

  // Members are keyed by user ID: sites don't know the member rows. Each answer is the organization with its members.
  api.post("/:id/members", scoped("organizations:members"), async (c) => {
    const input = addMemberInput.safeParse(await c.req.json().catch(() => undefined));
    if (!input.success) return invalid(c, input.error);
    const { user_id: added, role } = input.data;
    if (!roles.includes(role)) return invalidRole(c);
    const id = c.req.param("id");
    try {
      // Through the plugin, so its checks and the member webhook run as for its own routes.
      await auth.api.addMember({ body: { organizationId: id, userId: added, role: role as "member" } });
    } catch (error) {
      // The plugin's own check misses a second request that adds the same user at the same time.
      if (isUniqueViolation(error, "member_organization_user_idx")) {
        return c.json({ code: ErrorCode.USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION, message: "The user is already a member" }, 409);
      }
      if (!(error instanceof APIError)) throw error;
      const code = (error.body as { code?: string } | undefined)?.code;
      return c.json({ code, message: error.message }, memberErrorStatus[code ?? ""] ?? (error.statusCode as 400));
    }
    await logMemberChange(db, c, "member_added", added, { organization_id: id, role });
    return c.json(await readOrganization(db, id), 201);
  });

  api.delete("/:id/members/:userId", scoped("organizations:members"), async (c) => {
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

  api.patch("/:id/members/:userId", scoped("organizations:members"), async (c) => {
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
      await logMemberChange(tx, c, "member_role_changed", changed.data, { organization_id: id, role });
      await queueMemberEvent(tx, "organization.member.role_changed", id, changed.data);
    });
    if (result) return memberChangeFailure[result](c);
    return c.json(await readOrganization(db, id));
  });

  return api;
}
