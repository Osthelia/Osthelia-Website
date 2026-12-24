import type { WebhookEvent } from "@osthelia/id-contract";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { organizationSite, site, userSite, webhookDelivery } from "../db/schema/index.ts";

// The queue sets `occurred_at`.
type QueuedEvent = WebhookEvent extends infer Event ? (Event extends unknown ? Omit<Event, "occurred_at"> : never) : never;
type OrganizationEvent = Extract<QueuedEvent, { type: `organization.${string}` }>;
type UserEvent = Exclude<QueuedEvent, OrganizationEvent | { type: "user.groups_changed" }>;
type QueueDb = Pick<Db, "select" | "insert">;

const webhookConfigured = and(isNotNull(site.webhookUrl), isNotNull(site.webhookSecret));

export async function queueUserEvent(db: QueueDb, payload: UserEvent) {
  const userId = "user" in payload.data ? payload.data.user.id : payload.data.user_id;
  const destinations = await db
    .select({ siteId: site.id })
    .from(userSite)
    .innerJoin(site, eq(userSite.siteId, site.id))
    .where(and(eq(userSite.userId, userId), webhookConfigured));
  await insertDeliveries(db, destinations, payload);
}

/** Told to the sites the organization is on, or only to those given. */
export async function queueOrganizationEvent(db: QueueDb, payload: OrganizationEvent, only?: string[]) {
  const id = "organization" in payload.data ? payload.data.organization.id : payload.data.organization_id;
  const destinations = await db
    .select({ siteId: site.id })
    .from(organizationSite)
    .innerJoin(site, eq(site.id, organizationSite.siteId))
    .where(and(eq(organizationSite.organizationId, id), only && inArray(site.id, only), webhookConfigured));
  await insertDeliveries(db, destinations, payload);
}

/** Told to the sites that read groups, whether or not the user has used them: a role may be given before. */
export async function queueGroupsChanged(db: QueueDb, userId: string) {
  const destinations = await db
    .select({ siteId: site.id })
    .from(site)
    .where(and(sql`'groups:read' = ANY(${site.serviceScopes})`, webhookConfigured));
  await insertDeliveries(db, destinations, { type: "user.groups_changed", data: { user_id: userId } });
}

// Every destination gets the same body, stored once per delivery: retries send it unchanged.
async function insertDeliveries(db: QueueDb, destinations: { siteId: string }[], event: QueuedEvent) {
  if (destinations.length) {
    const payload = { type: event.type, occurred_at: new Date().toISOString(), data: event.data } as WebhookEvent;
    await db.insert(webhookDelivery).values(destinations.map(({ siteId }) => ({ siteId, event: payload.type, payload })));
  }
}
