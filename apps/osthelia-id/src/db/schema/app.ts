import { randomUUID } from "node:crypto";
import { relations, sql } from "drizzle-orm";
import { index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { member, oauthClient, organization, user, userRelations as authUserRelations } from "./auth.ts";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => randomUUID());
const time = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = (name = "created_at") => time(name).defaultNow().notNull();
const userId = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });
/** A user who did something. The row stays when that account is deleted. */
const actor = (name: string) => text(name).references(() => user.id, { onDelete: "set null" });
const textList = (name: string) => text(name).array().default([]).notNull();

export const userSocial = pgTable(
  "user_social",
  {
    id: id(),
    userId: userId(),
    platform: text("platform").notNull(),
    handle: text("handle").notNull(),
    position: integer("position").notNull(),
  },
  (table) => [index("user_social_user_id_idx").on(table.userId)],
);

export const userRelations = relations(user, (helpers) => ({
  ...authUserRelations.config(helpers),
  socials: helpers.many(userSocial),
}));

export const userSocialRelations = relations(userSocial, ({ one }) => ({
  user: one(user, { fields: [userSocial.userId], references: [user.id] }),
}));

export const group = pgTable("group", {
  id: id(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
});

export const userGroup = pgTable(
  "user_group",
  {
    userId: userId(),
    groupId: text("group_id")
      .notNull()
      .references(() => group.id, { onDelete: "cascade" }),
    addedBy: actor("added_by"),
    addedAt: createdAt("added_at"),
  },
  (table) => [primaryKey({ columns: [table.userId, table.groupId] }), index("user_group_group_id_idx").on(table.groupId)],
);

/** The groups allowed to sign in to a client that is not open to every account. */
export const oauthClientGroup = pgTable(
  "oauth_client_group",
  {
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    // Never cascades: losing the last group would open the client to everyone.
    groupId: text("group_id")
      .notNull()
      .references(() => group.id, { onDelete: "restrict" }),
  },
  (table) => [primaryKey({ columns: [table.clientId, table.groupId] }), index("oauth_client_group_group_id_idx").on(table.groupId)],
);

export const ostheliaAdmin = pgTable("osthelia_admin", {
  userId: userId().primaryKey(),
  addedBy: actor("added_by"),
  addedAt: createdAt("added_at"),
});

export const site = pgTable("site", {
  id: id(),
  host: text("host").notNull().unique(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  homeUrl: text("home_url").notNull(),
  pageUrls: jsonb("page_urls").$type<Record<string, string>>().default({}).notNull(),
  emailFrom: text("email_from").notNull(),
  emailBranding: jsonb("email_branding").$type<Record<string, string>>().default({}).notNull(),
  locales: textList("locales"),
  defaultLocale: text("default_locale").notNull(),
  legalLinks: jsonb("legal_links").$type<Record<string, string>>().default({}).notNull(),
  allowedRedirectOrigins: textList("allowed_redirect_origins"),
  webhookUrl: text("webhook_url"),
  webhookSecret: text("webhook_secret"),
  serviceKeyHash: text("service_key_hash").unique(),
  serviceScopes: textList("service_scopes"),
});

export const userSite = pgTable(
  "user_site",
  {
    userId: userId(),
    siteId: text("site_id")
      .notNull()
      .references(() => site.id, { onDelete: "cascade" }),
    firstSeenAt: createdAt("first_seen_at"),
    lastSeenAt: createdAt("last_seen_at"),
  },
  (table) => [primaryKey({ columns: [table.userId, table.siteId] }), index("user_site_site_id_idx").on(table.siteId)],
);

export const accountActivity = pgTable(
  "account_activity",
  {
    id: id(),
    // Both are null for a failed login with an unknown email, and after the account is deleted.
    userId: actor("user_id"),
    actorUserId: actor("actor_user_id"),
    siteId: text("site_id").references(() => site.id, { onDelete: "set null" }),
    type: text("type").notNull(),
    ipAddress: text("ip_address"),
    metadata: jsonb("metadata"),
    createdAt: createdAt(),
  },
  (table) => [index("account_activity_user_id_created_at_idx").on(table.userId, table.createdAt), index("account_activity_created_at_idx").on(table.createdAt)],
);

export const webhookDelivery = pgTable(
  "webhook_delivery",
  {
    id: id(),
    siteId: text("site_id")
      .notNull()
      .references(() => site.id, { onDelete: "cascade" }),
    event: text("event").notNull(),
    payload: jsonb("payload").notNull(),
    status: text("status", { enum: ["pending", "delivered", "failed"] })
      .default("pending")
      .notNull(),
    attempts: integer("attempts").default(0).notNull(),
    nextAttemptAt: createdAt("next_attempt_at"),
    lastError: text("last_error"),
    createdAt: createdAt(),
    deliveredAt: time("delivered_at"),
  },
  (table) => [index("webhook_delivery_status_next_attempt_at_idx").on(table.status, table.nextAttemptAt)],
);

/** What was copied from GC-Stats. Rows outlive a deletion, so that another import doesn't bring it back. */
export const gcsImport = pgTable(
  "gcs_import",
  {
    kind: text("kind", { enum: ["user", "organization"] }).notNull(),
    sourceId: text("source_id").notNull(),
    /** When the account was told about its new username. */
    notifiedAt: time("notified_at"),
  },
  (table) => [primaryKey({ columns: [table.kind, table.sourceId] })],
);

/** The sites an organization is used on: they receive its webhooks. */
export const organizationSite = pgTable(
  "organization_site",
  {
    // No foreign key: the rows are still needed to announce a deletion, and are removed right after.
    organizationId: text("organization_id").notNull(),
    siteId: text("site_id")
      .notNull()
      .references(() => site.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.organizationId, table.siteId] }), index("organization_site_site_id_idx").on(table.siteId)],
);

const organizationId = () =>
  text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" });

/** Roles shared by every site. What each one permits is up to the site. */
export const organizationRole = pgTable(
  "organization_role",
  {
    id: id(),
    organizationId: organizationId(),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("organization_role_name_idx").on(table.organizationId, sql`lower(${table.name})`)],
);

export const organizationMemberRole = pgTable(
  "organization_member_role",
  {
    memberId: text("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    roleId: text("role_id")
      .notNull()
      .references(() => organizationRole.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.memberId, table.roleId] }), index("organization_member_role_role_id_idx").on(table.roleId)],
);

/** A request to become the owner of an organization that has none. An Osthelia admin decides. */
export const organizationClaim = pgTable(
  "organization_claim",
  {
    id: id(),
    organizationId: organizationId(),
    userId: userId(),
    siteId: text("site_id").references(() => site.id, { onDelete: "set null" }),
    proofUrl: text("proof_url").notNull(),
    message: text("message"),
    status: text("status", { enum: ["pending", "approved", "rejected"] })
      .default("pending")
      .notNull(),
    decidedBy: actor("decided_by"),
    decidedAt: time("decided_at"),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("organization_claim_pending_idx")
      .on(table.organizationId, table.userId)
      .where(sql`status = 'pending'`),
    index("organization_claim_status_created_at_idx").on(table.status, table.createdAt),
  ],
);
