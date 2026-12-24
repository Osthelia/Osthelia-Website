import { createHash, randomUUID } from "node:crypto";
import { ErrorCode } from "@osthelia/id-contract";
import { makeSignature } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createApp } from "../app.ts";
import { invitationRateLimit, loadSites } from "../auth/auth.ts";
import type { Db } from "../db/index.ts";
import { accountActivity, member, organization, organizationClaim, organizationSite, rateLimit, site, user, webhookDelivery } from "../db/schema/index.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { decideClaim, addFirstOwner } from "./service.ts";

const origin = "https://site.test";
const secret = "test-only-secret-0123456789abcdef0123456789";
let db: Db;
let drop: () => Promise<void>;
let server: ReturnType<typeof createApp>;
let siteId: string;
let otherSiteId: string;
let appSiteId: string;
const sent: Parameters<Parameters<typeof createApp>[0]["sendEmail"]>[0][] = [];

const all = ["organizations:create", "organizations:update", "organizations:members", "organizations:read", "organizations:delete"];
// The first site keeps organizations without owner, the second has no scope, the third is another app.
const scopes = [[...all, "organizations:unclaimed"], [], all];

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  await db.insert(site).values(
    [origin, "https://other.test", "https://app.test"].map((url, index) => ({
      host: new URL(url).host,
      slug: `site-${index}`,
      name: `Site ${index}`,
      homeUrl: url,
      pageUrls: { organizationInvitation: `${url}/organization-invitation` },
      emailFrom: `no-reply@${new URL(url).host}`,
      defaultLocale: "en",
      webhookUrl: `${url}/webhook`,
      webhookSecret: "test-secret",
      serviceKeyHash: createHash("sha256").update(`key-${index}`).digest("hex"),
      serviceScopes: scopes[index]!,
    })),
  );
  const sites = await loadSites(db);
  const idOf = (host: string) => sites.find((row) => row.host === host)!.id;
  siteId = idOf("site.test");
  otherSiteId = idOf("other.test");
  appSiteId = idOf("app.test");
  server = createApp({
    db,
    sites,
    centralUrl: new URL("https://auth.osthelia.test"),
    passkeyRpId: "osthelia.test",
    secret,
    trustedProxies: [],
    sendEmail: async (email) => void sent.push(email),
  });
});

afterAll(async () => drop?.());
beforeEach(async () => {
  await db.delete(rateLimit);
  await db.delete(organization);
  await db.delete(organizationSite);
  await db.delete(user);
  await db.delete(webhookDelivery);
  await db.delete(accountActivity);
  sent.length = 0;
});

async function createUser(username: string) {
  const id = randomUUID();
  await db.insert(user).values({ id, name: username, username, email: `${username}@site.test` });
  const ctx = await server.auth.$context;
  const { token } = await ctx.internalAdapter.createSession(id, false, { siteId });
  const signature = await makeSignature(token, secret);
  return { id, email: `${username}@site.test`, cookie: `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(`${token}.${signature}`)}` };
}

const post = (path: string, cookie: string, body: unknown) =>
  server.app.request(`${origin}/o-id/organization/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { cookie, origin, "content-type": "application/json" },
  });

/** An organization made the way a site's server makes one: by the server, naming its owner. */
const createOrganization = async (ownerId: string, slug = "team", sites = [siteId, otherSiteId]) => {
  const created = await server.auth.api.createOrganization({ body: { name: "Team", slug, userId: ownerId } });
  await db.insert(organizationSite).values(sites.map((id) => ({ organizationId: created!.id, siteId: id })));
  await db.delete(webhookDelivery);
  return created!.id;
};

/** The queued events, without the time each was queued, which the webhook tests cover. */
const events = async () =>
  (await db.select().from(webhookDelivery)).map((row) => {
    const { occurred_at: occurredAt, ...event } = row.payload as { type: string; occurred_at: string; data: Record<string, unknown> };
    expect(occurredAt).toEqual(expect.any(String));
    return event;
  });

it("keeps the owner rules: only owners manage members and the organization", async () => {
  const owner = await createUser("owner");
  const plain = await createUser("plain");
  const target = await createUser("target");
  const id = await createOrganization(owner.id);
  await server.auth.api.addMember({ body: { organizationId: id, userId: plain.id, role: "member" } });

  const [ownerRow] = await db.select().from(member).where(eq(member.userId, owner.id));
  const asMember = (path: string, body: object) => post(path, plain.cookie, { organizationId: id, ...body });
  expect((await asMember("invite-member", { email: target.email, role: "member" })).status).toBe(403);
  expect((await asMember("update-member-role", { memberId: ownerRow!.id, role: "member" })).status).toBe(403);
  await server.auth.api.addMember({ body: { organizationId: id, userId: target.id, role: "member" } });
  const removal = await asMember("remove-member", { memberIdOrEmail: target.email });
  expect(await removal.json()).toMatchObject({ code: "YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER" });

  const invitee = await createUser("invitee");
  const invited = await post("invite-member", owner.cookie, { organizationId: id, email: invitee.email, role: "member" });
  expect(invited.status, await invited.clone().text()).toBe(200);
  const [membership] = await db.select().from(member).where(eq(member.userId, plain.id));
  const promoted = await post("update-member-role", owner.cookie, { organizationId: id, memberId: membership!.id, role: "owner" });
  expect(promoted.status, await promoted.clone().text()).toBe(200);
  expect(await db.select({ role: member.role }).from(member).where(eq(member.userId, plain.id))).toEqual([{ role: "owner" }]);
});

it("rejects every role but owner and member when adding, changing and inviting", async () => {
  const owner = await createUser("owner");
  const other = await createUser("other");
  const id = await createOrganization(owner.id);
  const third = await createUser("third");
  await server.auth.api.addMember({ body: { organizationId: id, userId: third.id, role: "member" } });
  const [thirdMembership] = await db.select().from(member).where(eq(member.userId, third.id));

  for (const role of ["admin", "owner,member", "", "custom"]) {
    const added = await server.auth.api.addMember({ body: { organizationId: id, userId: other.id, role: role as "member" } }).catch((error) => error);
    expect(added).toMatchObject({ body: { code: ErrorCode.INVALID_ROLE } });
    const invited = await post("invite-member", owner.cookie, { organizationId: id, email: other.email, role });
    // The plugin itself refuses names it doesn't know, with its own error.
    expect(invited.status, role).toBe(400);
    if (role === "admin") expect(await invited.json()).toMatchObject({ code: ErrorCode.INVALID_ROLE });
    const changed = await post("update-member-role", owner.cookie, { organizationId: id, memberId: thirdMembership!.id, role });
    expect(changed.status, role).toBe(400);
    // The plugin answers for empty and unknown names itself.
    if (role === "admin" || role === "owner,member") expect(await changed.json(), role).toMatchObject({ code: ErrorCode.INVALID_ROLE });
  }
  const arrayRole = await post("invite-member", owner.cookie, { organizationId: id, email: other.email, role: ["owner", "member"] });
  expect(arrayRole.status).toBe(400);
  expect(await db.select({ role: member.role }).from(member).where(eq(member.userId, third.id))).toEqual([{ role: "member" }]);
});

it("queues the organization events for the sites it is on", async () => {
  const owner = await createUser("owner");
  const joiner = await createUser("joiner");
  const created = await internal("POST", "", { name: "Team", slug: "team", owner_user_id: owner.id });
  const { id } = (await created.json()) as { id: string };
  const organizationData = (members: unknown[], fields = {}) => ({
    organization: { id, legacy_id: null, slug: "team", name: "Team", logo: null, logo_light: null, socials: [], roles: [], members, ...fields },
  });
  const ownerMember = { user_id: owner.id, role: "owner", role_ids: [] };
  const joinerMember = (role: string) => ({ user_id: joiner.id, role, role_ids: [] });

  const sent = async () => {
    const all = await events();
    await db.delete(webhookDelivery);
    return [...new Set(all.map((event) => JSON.stringify(event)))].map((event) => JSON.parse(event));
  };
  expect((await db.select().from(webhookDelivery)).map((row) => row.siteId)).toEqual([siteId]);
  expect(await sent()).toEqual([{ type: "organization.created", data: organizationData([ownerMember]) }]);
  await db.insert(organizationSite).values({ organizationId: id, siteId: otherSiteId });

  await internal("PATCH", `/${id}`, { name: "Renamed" });
  expect((await db.select().from(webhookDelivery)).map((row) => row.siteId).sort()).toEqual([siteId, otherSiteId].sort());
  expect(await sent()).toEqual([{ type: "organization.updated", data: organizationData([ownerMember], { name: "Renamed" }) }]);

  await server.auth.api.addMember({ body: { organizationId: id, userId: joiner.id, role: "member" } });
  expect(await sent()).toEqual([
    { type: "organization.member.added", data: { ...organizationData([ownerMember, joinerMember("member")], { name: "Renamed" }), user_id: joiner.id } },
  ]);

  const [joined] = await db.select().from(member).where(eq(member.userId, joiner.id));
  await post("update-member-role", owner.cookie, { organizationId: id, memberId: joined!.id, role: "owner" });
  expect(await sent()).toEqual([
    {
      type: "organization.member.role_changed",
      data: { ...organizationData([ownerMember, joinerMember("owner")], { name: "Renamed" }), user_id: joiner.id },
    },
  ]);

  await post("remove-member", owner.cookie, { organizationId: id, memberIdOrEmail: joiner.email });
  expect(await sent()).toEqual([
    { type: "organization.member.removed", data: { ...organizationData([ownerMember], { name: "Renamed" }), user_id: joiner.id } },
  ]);
});

it("lists the memberships in the session response", async () => {
  const owner = await createUser("owner");
  const id = await createOrganization(owner.id);
  const response = await server.app.request(`${origin}/o-id/get-session`, { headers: { cookie: owner.cookie } });
  expect(await response.json()).toMatchObject({ user: { organizations: [{ id, slug: "team", role: "owner" }] } });
});

const internal = (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, body: unknown, key = "key-0") =>
  server.internal.request(`http://internal.test/internal/organizations${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
  });

it("creates organizations only through a site key with the create scope", async () => {
  const owner = await createUser("owner");
  const input = { name: "Team", slug: "team", owner_user_id: owner.id };

  expect((await internal("POST", "", input, "wrong")).status).toBe(401);
  expect(await (await internal("POST", "", input, "key-1")).json()).toMatchObject({ code: ErrorCode.MISSING_SCOPE });
  expect(await db.$count(organization)).toBe(0);

  const created = await internal("POST", "", {
    ...input,
    logo: "https://site.test/logo.png",
    logo_light: "https://site.test/light.png",
    socials: [{ platform: "x", handle: "team" }],
  });
  expect(created.status, await created.clone().text()).toBe(201);
  const body = (await created.json()) as { id: string };
  expect(body).toEqual({
    id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    legacy_id: null,
    slug: "team",
    name: "Team",
    logo: "https://site.test/logo.png",
    logo_light: "https://site.test/light.png",
    socials: [{ platform: "x", handle: "team" }],
    roles: [],
    members: [{ user_id: owner.id, role: "owner", role_ids: [] }],
  });
  const types = (await events()).map((event) => event.type);
  expect(types).toContain("organization.created");

  expect(await (await internal("POST", "", { ...input, name: "Again" })).json()).toMatchObject({ code: ErrorCode.ORGANIZATION_SLUG_ALREADY_TAKEN });
});

it("validates what a site sends when creating an organization", async () => {
  const owner = await createUser("owner");
  const input = { name: "Team", slug: "team", owner_user_id: owner.id };
  for (const extra of [
    { logo: "http://site.test/logo.png" },
    { logo: "not a link" },
    { socials: { x: "team" } },
    { socials: [{ platform: "x" }] },
    { bio: "Bio" },
    { country_code: "DE" },
    { slug: "Not A Slug" },
    { id: "5" },
    { owner_user_id: "nobody" },
  ]) {
    const response = await internal("POST", "", { ...input, ...extra });
    expect([response.status, await response.json()], JSON.stringify(extra)).toEqual([400, expect.objectContaining({ code: ErrorCode.VALIDATION_ERROR })]);
  }
  const missing = await internal("POST", "", { ...input, owner_user_id: randomUUID() });
  expect([missing.status, await missing.json()]).toEqual([404, expect.objectContaining({ code: ErrorCode.USER_NOT_FOUND })]);
  expect(await db.$count(organization)).toBe(0);
});

it("edits an organization, its logo included, only through a site key with the update scope", async () => {
  const owner = await createUser("owner");
  const id = await createOrganization(owner.id);
  const path = `/${id}`;

  expect(await (await internal("PATCH", path, { name: "Renamed" }, "key-1")).json()).toMatchObject({ code: ErrorCode.MISSING_SCOPE });
  expect(await (await internal("PATCH", path, { logo: "http://site.test/a.png" })).json()).toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
  expect(await (await internal("PATCH", path, {})).json()).toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
  expect(await (await internal("PATCH", "/999999", { name: "Nope" })).json()).toMatchObject({ code: ErrorCode.ORGANIZATION_NOT_FOUND });
  expect(await events()).toEqual([]);

  const updated = await internal("PATCH", path, { name: "Renamed", logo: "https://site.test/logo.png", socials: [{ platform: "x", handle: "t" }] });
  expect(updated.status, await updated.clone().text()).toBe(200);
  expect(await updated.json()).toMatchObject({ id, name: "Renamed", logo: "https://site.test/logo.png", slug: "team" });
  expect((await events()).map((event) => event.type)).toEqual(["organization.updated", "organization.updated"]);

  const cleared = await internal("PATCH", path, { logo: null });
  expect(await cleared.json()).toMatchObject({ logo: null, name: "Renamed" });

  await createOrganization(owner.id, "other");
  expect(await (await internal("PATCH", path, { slug: "other" })).json()).toMatchObject({ code: ErrorCode.ORGANIZATION_SLUG_ALREADY_TAKEN });
});

const roleOf = async (userId: string) => (await db.select({ role: member.role }).from(member).where(eq(member.userId, userId)))[0]?.role;

it("manages members only through a site key with the members scope", async () => {
  const owner = await createUser("owner");
  const joiner = await createUser("joiner");
  const id = await createOrganization(owner.id);
  const members = `/${id}/members`;

  expect((await internal("POST", members, { user_id: joiner.id, role: "member" }, "wrong")).status).toBe(401);
  for (const [method, path, body] of [
    ["POST", members, { user_id: joiner.id, role: "member", role_ids: [] }],
    ["PATCH", `${members}/${owner.id}`, { role: "member" }],
    ["DELETE", `${members}/${owner.id}`, undefined],
  ] as const) {
    const response = await internal(method, path, body, "key-1");
    expect([response.status, await response.json()], method).toEqual([403, expect.objectContaining({ code: ErrorCode.MISSING_SCOPE })]);
  }
  expect(await db.$count(member)).toBe(1);
  expect(await events()).toEqual([]);
  expect(await db.$count(accountActivity)).toBe(0);
});

it("adds, changes and removes members from a site, with the webhooks and the activity log", async () => {
  const owner = await createUser("owner");
  const joiner = await createUser("joiner");
  const id = await createOrganization(owner.id);
  const members = `/${id}/members`;
  const snapshot = (list: unknown[]) => expect.objectContaining({ id, members: list });
  const ownerMember = { user_id: owner.id, role: "owner", role_ids: [] };

  const added = await internal("POST", members, { user_id: joiner.id.toUpperCase(), role: "member" });
  expect([added.status, await added.json()]).toEqual([201, snapshot([ownerMember, { user_id: joiner.id, role: "member", role_ids: [] }])]);
  expect(await events()).toContainEqual({
    type: "organization.member.added",
    data: { organization: snapshot([ownerMember, { user_id: joiner.id, role: "member", role_ids: [] }]), user_id: joiner.id },
  });
  await db.delete(webhookDelivery);

  const promoted = await internal("PATCH", `${members}/${joiner.id}`, { role: "owner" });
  expect([promoted.status, await promoted.json()]).toEqual([200, snapshot([ownerMember, { user_id: joiner.id, role: "owner", role_ids: [] }])]);
  expect(await events()).toContainEqual({
    type: "organization.member.role_changed",
    data: { organization: snapshot([ownerMember, { user_id: joiner.id, role: "owner", role_ids: [] }]), user_id: joiner.id },
  });
  await db.delete(webhookDelivery);

  // The same role again changes nothing.
  expect((await internal("PATCH", `${members}/${joiner.id}`, { role: "owner" })).status).toBe(200);
  expect(await events()).toEqual([]);

  // With a second owner, the first can step down and leave.
  expect((await internal("PATCH", `${members}/${owner.id}`, { role: "member" })).status).toBe(200);
  await db.delete(webhookDelivery);
  const removed = await internal("DELETE", `${members}/${owner.id}`, undefined);
  expect([removed.status, await removed.json()]).toEqual([200, snapshot([{ user_id: joiner.id, role: "owner", role_ids: [] }])]);
  expect(await events()).toContainEqual({
    type: "organization.member.removed",
    data: { organization: snapshot([{ user_id: joiner.id, role: "owner", role_ids: [] }]), user_id: owner.id },
  });

  const log = await db.select().from(accountActivity);
  expect(log.map(({ type, userId, actorUserId, siteId: loggedSite, metadata }) => ({ type, userId, actorUserId, siteId: loggedSite, metadata }))).toEqual(
    expect.arrayContaining([
      { type: "admin.organization.member_added", userId: joiner.id, actorUserId: null, siteId, metadata: { organization_id: id, role: "member" } },
      { type: "admin.organization.member_role_changed", userId: joiner.id, actorUserId: null, siteId, metadata: { organization_id: id, role: "owner" } },
      { type: "admin.organization.member_role_changed", userId: owner.id, actorUserId: null, siteId, metadata: { organization_id: id, role: "member" } },
      { type: "admin.organization.member_removed", userId: owner.id, actorUserId: null, siteId, metadata: { organization_id: id } },
    ]),
  );
  expect(log).toHaveLength(4);
});

it("keeps an owner in every organization when a site changes members", async () => {
  const owner = await createUser("owner");
  const plain = await createUser("plain");
  const id = await createOrganization(owner.id);
  await server.auth.api.addMember({ body: { organizationId: id, userId: plain.id, role: "member" } });
  await db.delete(webhookDelivery);
  const members = `/${id}/members`;

  for (const [method, body] of [
    ["PATCH", { role: "member" }],
    ["DELETE", undefined],
  ] as const) {
    const response = await internal(method, `${members}/${owner.id}`, body);
    expect([response.status, await response.json()], method).toEqual([409, expect.objectContaining({ code: ErrorCode.ORGANIZATION_OWNERSHIP_REQUIRED })]);
  }
  expect(await roleOf(owner.id)).toBe("owner");
  expect(await events()).toEqual([]);
  expect(await db.$count(accountActivity)).toBe(0);

  // Removing a plain member is fine.
  expect((await internal("DELETE", `${members}/${plain.id}`, undefined)).status).toBe(200);
  expect(await roleOf(plain.id)).toBeUndefined();
});

it("adds a user only once, also when the plugin's own check is raced", async () => {
  const owner = await createUser("owner");
  const id = await createOrganization(owner.id);

  // The database refuses a second row for the same user even past the plugin's check.
  const ctx = await server.auth.$context;
  const duplicate = await ctx.adapter
    .create({ model: "member", data: { organizationId: id, userId: owner.id, role: "member", createdAt: new Date() } })
    .catch((error: unknown) => error);
  expect(duplicate).toBeInstanceOf(Error);
  expect(await db.$count(member, eq(member.userId, owner.id))).toBe(1);

  // A second request that passed the check at the same time gets that error from the plugin; timing can't be forced here.
  const joiner = await createUser("joiner");
  const addMember = vi.spyOn(server.auth.api, "addMember").mockRejectedValueOnce(duplicate);
  try {
    const raced = await internal("POST", `/${id}/members`, { user_id: joiner.id, role: "member" });
    expect([raced.status, await raced.json()]).toEqual([409, expect.objectContaining({ code: ErrorCode.USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION })]);
  } finally {
    addMember.mockRestore();
  }
  expect(await db.$count(accountActivity)).toBe(0);
});

it("answers a site's member changes with contract errors", async () => {
  const owner = await createUser("owner");
  const outsider = await createUser("outsider");
  const id = await createOrganization(owner.id);
  const members = `/${id}/members`;
  const expectError = async (response: Response, status: number, code: string) =>
    expect([response.status, await response.json()]).toEqual([status, expect.objectContaining({ code })]);

  for (const role of ["admin", "owner,member", ""]) {
    await expectError(await internal("POST", members, { user_id: outsider.id, role }), 400, ErrorCode.INVALID_ROLE);
    await expectError(await internal("PATCH", `${members}/${owner.id}`, { role }), 400, ErrorCode.INVALID_ROLE);
  }
  await expectError(await internal("POST", members, { user_id: "nobody", role: "member" }), 400, ErrorCode.VALIDATION_ERROR);
  await expectError(await internal("POST", members, { user_id: outsider.id }), 400, ErrorCode.VALIDATION_ERROR);
  await expectError(await internal("POST", members, { user_id: outsider.id, role: "member", extra: true }), 400, ErrorCode.VALIDATION_ERROR);
  await expectError(await internal("PATCH", `${members}/${owner.id}`, {}), 400, ErrorCode.VALIDATION_ERROR);
  await expectError(await internal("POST", members, { user_id: randomUUID(), role: "member" }), 404, ErrorCode.USER_NOT_FOUND);
  await expectError(await internal("POST", members, { user_id: owner.id, role: "member" }), 409, ErrorCode.USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION);
  await expectError(await internal("POST", "/999999/members", { user_id: outsider.id, role: "member" }), 404, ErrorCode.ORGANIZATION_NOT_FOUND);
  for (const method of ["PATCH", "DELETE"] as const) {
    const body = method === "PATCH" ? { role: "owner" } : undefined;
    await expectError(await internal(method, `${members}/${outsider.id}`, body), 404, ErrorCode.MEMBER_NOT_FOUND);
    await expectError(await internal(method, `${members}/not-a-user`, body), 404, ErrorCode.MEMBER_NOT_FOUND);
    await expectError(await internal(method, `/999999/members/${owner.id}`, body), 404, ErrorCode.ORGANIZATION_NOT_FOUND);
  }
  expect(await db.$count(member)).toBe(1);
  expect(await events()).toEqual([]);
  expect(await db.$count(accountActivity)).toBe(0);
});

it("blocks the plugin routes that users shouldn't have", async () => {
  const owner = await createUser("owner");
  const id = await createOrganization(owner.id);
  for (const route of ["create", "update", "delete", "set-active", "create-team", "create-role", "list-roles"]) {
    const response = await post(route, owner.cookie, { organizationId: id, name: "X", slug: "x", data: { name: "X" } });
    expect(response.status, route).toBe(404);
  }
  expect(await db.$count(organization)).toBe(1);
  expect((await post("check-slug", owner.cookie, { slug: "free" })).status).toBe(200);
  expect((await post("leave", owner.cookie, { organizationId: id })).status).not.toBe(404);
});

it("sends invitations with the branding of the site they were sent from", async () => {
  const owner = await createUser("owner");
  const id = await createOrganization(owner.id);
  const invited = await post("invite-member", owner.cookie, { organizationId: id, email: "new@site.test", role: "member" });
  const invitation = (await invited.json()) as { id: string };

  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ to: "new@site.test", from: "Site 0 <no-reply@site.test>", subject: "You're invited to join Team on Site 0" });
  expect(sent[0]!.text).toContain(`${origin}/organization-invitation?token=${invitation.id}`);
});

it("sends invitations from one client no more than 10 a minute", async () => {
  const owner = await createUser("owner");
  const id = await createOrganization(owner.id);
  const invite = (index: number) => post("invite-member", owner.cookie, { organizationId: id, email: `new${index}@site.test`, role: "member" });

  const statuses = [];
  for (let index = 0; index <= invitationRateLimit.max; index++) statuses.push((await invite(index)).status);

  expect(statuses).toEqual([...Array<number>(invitationRateLimit.max).fill(200), 429]);
  expect(sent).toHaveLength(invitationRateLimit.max);
});

it("has an invitation text in every locale", async () => {
  const { messages } = await import("../email/messages.ts");
  for (const [locale, texts] of Object.entries(messages)) {
    expect(texts.invitation, locale).toMatchObject({ subject: expect.stringContaining("{organization}"), body: expect.any(String), cta: expect.any(String) });
  }
});

const deleteAccount = (cookie: string) =>
  server.app.request(`${origin}/o-id/account/delete`, {
    method: "POST",
    body: JSON.stringify({ confirm: true }),
    headers: { cookie, origin, "content-type": "application/json" },
  });

it("blocks deleting the account of the last owner of a shared organization", async () => {
  const owner = await createUser("owner");
  const other = await createUser("other");
  const id = await createOrganization(owner.id);
  await server.auth.api.addMember({ body: { organizationId: id, userId: other.id, role: "member" } });
  await db.delete(webhookDelivery);

  const blocked = await deleteAccount(owner.cookie);
  expect([blocked.status, await blocked.json()]).toEqual([409, expect.objectContaining({ code: ErrorCode.ORGANIZATION_OWNERSHIP_REQUIRED })]);
  expect(await db.$count(user, eq(user.id, owner.id))).toBe(1);
  expect(await events()).toEqual([]);

  // With a second owner, the account can go and the organization stays.
  const [row] = await db.select().from(member).where(eq(member.userId, other.id));
  await post("update-member-role", owner.cookie, { organizationId: id, memberId: row!.id, role: "owner" });
  await db.delete(webhookDelivery);
  expect((await deleteAccount(owner.cookie)).status).toBe(200);
  expect(await db.$count(organization)).toBe(1);
  expect((await events()).map((event) => event.type)).toEqual(expect.arrayContaining(["organization.member.removed"]));
  expect((await events()).map((event) => event.type)).not.toContain("organization.deleted");
});

it("deletes an organization with the account of its only member", async () => {
  const owner = await createUser("owner");
  const id = await createOrganization(owner.id, "team", [otherSiteId]);

  expect((await deleteAccount(owner.cookie)).status).toBe(200);
  expect(await db.$count(organization)).toBe(0);
  const sentEvents = await events();
  expect(sentEvents).toContainEqual(expect.objectContaining({ type: "organization.member.removed", data: expect.objectContaining({ user_id: owner.id }) }));
  expect(sentEvents).toContainEqual({ type: "organization.deleted", data: { organization_id: id } });
});

it("fires member.removed for every organization a deleted account belonged to", async () => {
  const owner = await createUser("owner");
  const leaver = await createUser("leaver");
  const first = await createOrganization(owner.id, "first");
  const second = await createOrganization(owner.id, "second");
  for (const id of [first, second]) await server.auth.api.addMember({ body: { organizationId: id, userId: leaver.id, role: "member" } });
  await db.delete(webhookDelivery);

  expect((await deleteAccount(leaver.cookie)).status).toBe(200);
  const removed = (await events()).filter((event) => event.type === "organization.member.removed");
  expect(new Set(removed.map((event) => (event.data.organization as { id: string }).id))).toEqual(new Set([first, second]));
  expect(await db.$count(organization)).toBe(2);
});

it("keeps an organization without owner on the site that lists them", async () => {
  const owner = await createUser("owner");
  await createOrganization(owner.id, "team", [siteId, appSiteId]);

  expect((await deleteAccount(owner.cookie)).status).toBe(200);
  expect(await db.$count(organization)).toBe(1);
  expect(await db.$count(member)).toBe(0);
  expect(await db.select({ siteId: organizationSite.siteId }).from(organizationSite)).toEqual([{ siteId }]);
  const rows = await db.select().from(webhookDelivery);
  const to = (target: string) => rows.filter((row) => row.siteId === target).map((row) => row.event);
  expect(to(appSiteId)).toContain("organization.deleted");
  expect(to(siteId)).toContain("organization.member.removed");
  expect(to(siteId)).not.toContain("organization.deleted");
});

it("removes an organization from one site, and deletes it with the last", async () => {
  const owner = await createUser("owner");
  const id = await createOrganization(owner.id, "team", [siteId, appSiteId]);

  expect(await (await internal("DELETE", `/${id}`, undefined, "key-2")).json()).toEqual({ deleted: false });
  expect((await internal("PATCH", `/${id}`, { name: "Gone" }, "key-2")).status).toBe(404);
  await internal("PATCH", `/${id}`, { name: "Renamed" });
  expect((await db.select().from(webhookDelivery)).map((row) => row.siteId)).toEqual([siteId]);

  expect(await (await internal("DELETE", `/${id}`, undefined)).json()).toEqual({ deleted: true });
  expect(await db.$count(organization)).toBe(0);
});

it("finds an organization by its former number, only for a site it is on", async () => {
  const owner = await createUser("owner");
  const id = await createOrganization(owner.id, "team", [siteId]);
  await db.update(organization).set({ legacyId: "14" }).where(eq(organization.id, id));

  expect(await (await internal("GET", "/legacy/14", undefined)).json()).toMatchObject({ id, legacy_id: "14" });
  expect((await internal("GET", "/legacy/14", undefined, "key-2")).status).toBe(404);
  expect((await internal("GET", "/legacy/15", undefined)).status).toBe(404);
});

it("puts an organization on another site only for one of its owners", async () => {
  const owner = await createUser("owner");
  const outsider = await createUser("outsider");
  const id = await createOrganization(owner.id, "team", [siteId]);

  const refused = await internal("POST", `/${id}/sites`, { user_id: outsider.id }, "key-2");
  expect([refused.status, await refused.json()]).toEqual([403, expect.objectContaining({ code: ErrorCode.NOT_ORGANIZATION_OWNER })]);
  expect((await internal("POST", `/${id}/sites`, { user_id: owner.id }, "key-2")).status).toBe(200);
  expect((await events()).map((event) => event.type)).toEqual(["organization.created"]);
  expect((await internal("GET", `/${id}`, undefined, "key-2")).status).toBe(200);
});

it("lists an organization without owner until a claim is approved", async () => {
  const claimant = await createUser("claimant");
  const rival = await createUser("rival");
  const input = { name: "Orphans", slug: "orphans" };
  expect((await internal("POST", "", input, "key-2")).status).toBe(403);
  const created = await internal("POST", "", input);
  expect(created.status, await created.clone().text()).toBe(201);
  const { id } = (await created.json()) as { id: string };

  expect(await (await internal("GET", "?query=orph", undefined, "key-2")).json()).toEqual([
    { id, slug: "orphans", name: "Orphans", logo: null, claimed: false },
  ]);
  // Only the site that keeps it can name the first owner directly, and it has to be an owner.
  expect((await internal("POST", `/${id}/members`, { user_id: claimant.id, role: "member" })).status).toBe(409);
  expect((await internal("POST", `/${id}/sites`, { user_id: claimant.id }, "key-2")).status).toBe(403);

  const claim = (userId: string) => internal("POST", `/${id}/claims`, { user_id: userId, proof_url: "https://discord.gg/team" }, "key-2");
  expect((await claim(claimant.id)).status).toBe(201);
  expect(await (await claim(claimant.id)).json()).toMatchObject({ code: ErrorCode.ORGANIZATION_CLAIM_ALREADY_PENDING });
  expect((await claim(rival.id)).status).toBe(201);

  const [pending] = await db.select().from(organizationClaim).where(eq(organizationClaim.userId, claimant.id));
  await db.transaction(async (tx) => {
    const decided = await decideClaim(tx, pending!.id, true, rival.id);
    await addFirstOwner(tx, decided.organizationId, decided.userId);
  });
  expect(await db.select({ userId: member.userId, role: member.role }).from(member)).toEqual([{ userId: claimant.id, role: "owner" }]);
  expect((await db.select().from(organizationClaim)).map((row) => row.status).sort()).toEqual(["approved", "rejected"]);
  expect(await (await claim(rival.id)).json()).toMatchObject({ code: ErrorCode.ORGANIZATION_ALREADY_CLAIMED });
});

it("shares custom roles, which owners don't hold", async () => {
  const owner = await createUser("owner");
  const joiner = await createUser("joiner");
  const id = await createOrganization(owner.id);
  await internal("POST", `/${id}/members`, { user_id: joiner.id, role: "member" });

  const created = await internal("POST", `/${id}/roles`, { name: "Community manager" });
  expect(created.status, await created.clone().text()).toBe(201);
  const [role] = ((await created.json()) as { roles: { id: string }[] }).roles;
  expect(await (await internal("POST", `/${id}/roles`, { name: "community MANAGER" })).json()).toMatchObject({ code: ErrorCode.ROLE_NAME_IS_ALREADY_TAKEN });

  const assign = (userId: string, roleIds: string[]) => internal("PUT", `/${id}/members/${userId}/roles`, { role_ids: roleIds });
  expect(await (await assign(joiner.id, [role!.id])).json()).toMatchObject({ members: [{ role_ids: [] }, { role_ids: [role!.id] }] });
  expect((await assign(owner.id, [role!.id])).status).toBe(400);
  expect((await assign(joiner.id, ["unknown"])).status).toBe(404);

  const promoted = await internal("PATCH", `/${id}/members/${joiner.id}`, { role: "owner" });
  expect(await promoted.json()).toMatchObject({ members: [{ role_ids: [] }, { role: "owner", role_ids: [] }] });
  expect(await (await internal("DELETE", `/${id}/roles/${role!.id}`, undefined)).json()).toMatchObject({ roles: [] });
});

it("lets owners manage their organization from the account pages", async () => {
  const owner = await createUser("owner");
  const plain = await createUser("plain");
  const outsider = await createUser("outsider");
  const id = await createOrganization(owner.id);
  await internal("POST", `/${id}/members`, { user_id: plain.id, role: "member" });
  const account = (path: string, cookie: string, body?: unknown) =>
    server.app.request(`${origin}/o-id/organizations/${path}`, {
      method: body === undefined ? "GET" : "POST",
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { cookie, origin, "content-type": "application/json" },
    });

  const edit = { id, changes: { name: "Mine", socials: [{ platform: "x", handle: "mine" }] } };
  expect(await (await account("update", plain.cookie, edit)).json()).toMatchObject({ code: ErrorCode.NOT_ORGANIZATION_OWNER });
  expect((await account("update", outsider.cookie, edit)).status).toBe(404);
  expect((await account("update", owner.cookie, { id, changes: { logo: "http://site.test/a.png" } })).status).toBe(400);
  expect((await account("update", owner.cookie, edit)).status).toBe(200);
  expect((await account("roles/create", owner.cookie, { id, name: "Caster" })).status).toBe(200);
  expect((await account("roles/create", plain.cookie, { id, name: "Other" })).status).toBe(403);

  const mine = (await (await account("mine", owner.cookie)).json()) as { roles: { id: string }[] }[];
  expect(mine).toMatchObject([{ id, name: "Mine", role: "owner", roles: [{ name: "Caster" }], members: [{ name: "owner" }, { name: "plain" }] }]);
  expect((await account("members/roles", owner.cookie, { id, user_id: plain.id, role_ids: [mine[0]!.roles[0]!.id] })).status).toBe(200);
  expect(await (await account("mine", plain.cookie)).json()).toMatchObject([{ role: "member", invitations: [] }]);
  expect(await (await account("mine", outsider.cookie)).json()).toEqual([]);
});

it("tells the sites when a member joins by invitation and when one leaves", async () => {
  const owner = await createUser("owner");
  const invitee = await createUser("invitee");
  await db.update(user).set({ emailVerified: true }).where(eq(user.id, invitee.id));
  const id = await createOrganization(owner.id);
  const invited = await post("invite-member", owner.cookie, { organizationId: id, email: invitee.email, role: "member" });
  const { id: invitationId } = (await invited.json()) as { id: string };

  const accepted = await post("accept-invitation", invitee.cookie, { invitationId });
  expect(accepted.status, await accepted.clone().text()).toBe(200);
  // One event for each of the two sites.
  const added = ["organization.member.added", invitee.id];
  expect((await events()).map((event) => [event.type, event.data.user_id])).toEqual([added, added]);

  await db.delete(webhookDelivery);
  // The only owner can't leave, so nothing is sent.
  expect((await post("leave", owner.cookie, { organizationId: id })).status).toBe(400);
  expect(await events()).toEqual([]);
  const left = await post("leave", invitee.cookie, { organizationId: id });
  expect(left.status, await left.clone().text()).toBe(200);
  const removed = ["organization.member.removed", invitee.id];
  expect((await events()).map((event) => [event.type, event.data.user_id])).toEqual([removed, removed]);
});

it("says in the search whether an organization has an owner", async () => {
  const owner = await createUser("owner");
  await createOrganization(owner.id, "owned");
  await db.insert(organization).values({ name: "Team", slug: "free", createdAt: new Date() });
  const results = (await (await internal("GET", "?query=team", undefined)).json()) as { slug: string; claimed: boolean }[];
  expect(Object.fromEntries(results.map(({ slug, claimed }) => [slug, claimed]))).toEqual({ owned: true, free: false });
});

it("keeps the social links an owner-made organization is created with", async () => {
  const owner = await createUser("owner");
  const socials = [{ platform: "twitter", handle: "team" }];
  const created = await internal("POST", "", { name: "Team", slug: "team", owner_user_id: owner.id, socials });
  expect(await created.json()).toMatchObject({ socials });
});

it("gives an organization without members only one first owner", async () => {
  const first = await createUser("first");
  const second = await createUser("second");
  const id = randomUUID();
  await db.insert(organization).values({ id, name: "Team", slug: "free", createdAt: new Date() });
  await db.transaction((tx) => addFirstOwner(tx, id, first.id));
  await expect(db.transaction((tx) => addFirstOwner(tx, id, second.id))).rejects.toMatchObject({ body: { code: ErrorCode.ORGANIZATION_ALREADY_CLAIMED } });
  expect(await db.select({ userId: member.userId }).from(member)).toEqual([{ userId: first.id }]);
});
