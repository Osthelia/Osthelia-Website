import { randomUUID } from "node:crypto";
import type { Group, GroupMember } from "@osthelia/id-contract";
import { hashPassword, makeSignature } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import * as client from "openid-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import type { Db } from "../db/index.ts";
import { account, accountActivity, group, oauthClient, ostheliaAdmin, passkey, user, userGroup } from "../db/schema/index.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { loadSites } from "./auth.ts";

const centralHost = "auth.osthelia.test";
const issuer = `https://${centralHost}`;
const secret = "test-only-secret-0123456789abcdef0123456789";
const proxy = { incoming: { socket: { remoteAddress: "10.0.0.5" } } } as never;
const redirect = "http://127.0.0.1/callback";

let db: Db;
let drop: () => Promise<void>;
let instance: ReturnType<typeof createApp>;
let nextIp = 0;

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  instance = createApp({
    db,
    sites: await loadSites(db),
    centralUrl: new URL(issuer),
    passkeyRpId: "osthelia.test",
    secret,
    trustedProxies: ["10.0.0.0/8"],
    sendEmail: async () => {},
  });
});

afterAll(() => drop?.());

function send(
  path: string,
  { body, cookie, hostname = centralHost, headers = {} }: { body?: object; cookie?: string; hostname?: string; headers?: Record<string, string> } = {},
) {
  const base = { origin: `https://${hostname}`, "x-forwarded-for": `198.51.100.${++nextIp}, 10.0.0.4`, ...(cookie && { cookie }), ...(headers as object) };
  return instance.app.request(
    `https://${hostname}${path}`,
    body ? { method: "POST", body: JSON.stringify(body), headers: { ...base, "content-type": "application/json" } } : { headers: base },
    proxy,
  );
}

/** A user with a central session. A `totp` session's user has 2FA turned on unless told otherwise. */
async function createUser(authMethod?: string, { twoFactorEnabled = authMethod === "totp" } = {}) {
  const id = randomUUID();
  await db.insert(user).values({ id, email: `${id}@example.test`, name: "Test", emailVerified: true, twoFactorEnabled });
  await db.insert(account).values({ id: randomUUID(), userId: id, providerId: "credential", accountId: id, password: await hashPassword("unused password") });
  return { id, cookie: await sessionCookie(id, authMethod) };
}

async function sessionCookie(userId: string, authMethod?: string) {
  const ctx = await instance.auth.$context;
  const session = await ctx.internalAdapter.createSession(userId, false, { authMethod });
  return `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(`${session.token}.${await makeSignature(session.token, secret)}`)}`;
}

const api = (path: string, who: { cookie: string }, body?: object, hostname?: string) =>
  send(`/o-id/admin/groups${path}`, { cookie: who.cookie, body, hostname });
const slugs = async () => ((await (await api("", admin)).json()) as Group[]).map((entry) => entry.slug);

let admin: Awaited<ReturnType<typeof createUser>>;
let member: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  admin = await createUser("totp");
  member = await createUser("password", { twoFactorEnabled: true });
  await db.insert(ostheliaAdmin).values({ userId: admin.id });
});

describe("seed", () => {
  it("has the six tool groups", async () => {
    expect(await slugs()).toEqual(["tools:argocd", "tools:argocd-admin", "tools:grafana", "tools:grafana-admin", "tools:rustrak", "tools:staging"]);
  });
});

describe("group API", () => {
  it("is for Osthelia admins with a strong session on the central host", async () => {
    const weakAdmin = await createUser("password");
    await db.insert(ostheliaAdmin).values({ userId: weakAdmin.id });
    const [first] = await db.select().from(group);

    for (const [path, body] of [
      ["", undefined],
      ["/create", { slug: "nope" }],
      ["/delete", { group_id: first!.id }],
      [`/members?group_id=${first!.id}`, undefined],
      ["/add-member", { group_id: first!.id, user_id: member.id }],
      ["/remove-member", { group_id: first!.id, user_id: member.id }],
    ] as const) {
      expect((await send(`/o-id/admin/groups${path}`, { body })).status, `${path} without a session`).toBe(401);
      expect(await (await api(path, member, body)).json(), `${path} as a member`).toMatchObject({ code: "NOT_ADMIN" });
      expect(await (await api(path, weakAdmin, body)).json(), `${path} with a password session`).toMatchObject({ code: "TWO_FACTOR_REQUIRED" });
      expect((await api(path, admin, body, "gc-stats.test")).status, `${path} on a site`).toBeOneOf([400, 404]);
    }
    expect(await db.$count(group)).toBe(6);
    expect(await db.$count(userGroup)).toBe(0);
  });

  it("creates, lists and deletes groups", async () => {
    const created = await api("/create", admin, { slug: "tools:test", description: "Test tool" });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ slug: "tools:test", description: "Test tool", member_count: 0 });
    expect(await api("/create", admin, { slug: "tools:test" })).toHaveProperty("status", 409);
    expect(await (await api("/create", admin, { slug: "tools:test" })).json()).toMatchObject({ code: "GROUP_ALREADY_EXISTS" });
    expect((await api("/create", admin, { slug: "Not Valid" })).status).toBe(400);
    expect(await slugs()).toContain("tools:test");

    const { id } = (await db.select().from(group).where(eq(group.slug, "tools:test")))[0]!;
    expect((await api("/delete", admin, { group_id: id })).status).toBe(200);
    expect(await slugs()).not.toContain("tools:test");
    expect(await (await api("/delete", admin, { group_id: id })).json()).toMatchObject({ code: "GROUP_NOT_FOUND" });
  });

  it("adds and removes members, and records who did it", async () => {
    const [grafana] = await db.select().from(group).where(eq(group.slug, "tools:grafana"));
    const groupId = grafana!.id;
    await db.delete(accountActivity);

    expect((await api("/add-member", admin, { group_id: groupId, user_id: member.id })).status).toBe(200);
    expect((await api("/add-member", admin, { group_id: groupId, user_id: member.id })).status).toBe(200);
    expect(await (await api("/add-member", admin, { group_id: groupId, user_id: "nobody" })).json()).toMatchObject({ code: "USER_NOT_FOUND" });
    expect(await (await api("/add-member", admin, { group_id: "nothing", user_id: member.id })).json()).toMatchObject({ code: "GROUP_NOT_FOUND" });

    const members = (await (await api(`/members?group_id=${groupId}`, admin)).json()) as GroupMember[];
    expect(members).toMatchObject([{ user_id: member.id, added_by: admin.id }]);
    expect(((await (await api("", admin)).json()) as Group[]).find((entry) => entry.slug === "tools:grafana")).toMatchObject({ member_count: 1 });

    expect((await api("/remove-member", admin, { group_id: groupId, user_id: member.id })).status).toBe(200);
    expect((await api("/remove-member", admin, { group_id: groupId, user_id: member.id })).status).toBe(200);
    expect(await db.$count(userGroup)).toBe(0);

    const log = await db.select().from(accountActivity);
    expect(log.map(({ type }) => type).sort()).toEqual(["admin.group.member_added", "admin.group.member_removed"]);
    expect(log.every((entry) => entry.userId === member.id && entry.actorUserId === admin.id)).toBe(true);
  });

  it("adds only users with 2FA or a passkey", async () => {
    const [grafana] = await db.select().from(group).where(eq(group.slug, "tools:grafana"));
    const groupId = grafana!.id;
    const passwordOnly = await createUser("password");
    const added = await api("/add-member", admin, { group_id: groupId, user_id: passwordOnly.id });
    expect(added.status).toBe(400);
    expect(await added.json()).toMatchObject({ code: "GROUP_MEMBER_TWO_FACTOR_REQUIRED" });
    expect(await db.$count(userGroup)).toBe(0);

    await db.insert(passkey).values({
      id: randomUUID(),
      userId: passwordOnly.id,
      publicKey: "unused",
      credentialID: randomUUID(),
      counter: 0,
      deviceType: "multiDevice",
      backedUp: true,
    });
    expect((await api("/add-member", admin, { group_id: groupId, user_id: passwordOnly.id })).status).toBe(200);
    expect(await db.$count(userGroup)).toBe(1);
    await api("/remove-member", admin, { group_id: groupId, user_id: passwordOnly.id });
  });

  it("drops a deleted group's memberships", async () => {
    const created = (await (await api("/create", admin, { slug: "tools:gone" })).json()) as Group;
    await api("/add-member", admin, { group_id: created.id, user_id: member.id });
    await api("/delete", admin, { group_id: created.id });
    expect(await db.$count(userGroup)).toBe(0);
  });
});

describe("groups claim", () => {
  const fetchApp: client.CustomFetch = async (url, init) => {
    const target = new URL(url);
    return instance.app.request(
      `https://${target.host}${target.pathname}${target.search}`,
      {
        ...(init as RequestInit),
        headers: { ...Object.fromEntries(new Headers(init.headers)), "x-forwarded-host": target.host, "x-forwarded-for": "192.0.2.10" },
      },
      proxy,
    );
  };

  async function signInTo(internal: boolean, cookie: string) {
    const created = await instance.auth.api.adminCreateOAuthClient({
      body: { skip_consent: true, redirect_uris: [redirect], token_endpoint_auth_method: "none", application_type: "native", scope: "openid profile" } as never,
      headers: new Headers({ cookie: admin.cookie, "x-forwarded-host": centralHost }),
    });
    if (internal) await db.update(oauthClient).set({ internal }).where(eq(oauthClient.clientId, created.client_id));
    const config = await client.discovery(new URL(issuer), created.client_id, undefined, client.None(), { [client.customFetch]: fetchApp });
    config[client.customFetch] = fetchApp;
    client.allowInsecureRequests(config);
    const verifier = client.randomPKCECodeVerifier();
    const state = client.randomState();
    const url = client.buildAuthorizationUrl(config, {
      redirect_uri: redirect,
      scope: "openid profile",
      state,
      code_challenge: await client.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
    });
    const response = await fetchApp(url.href, { headers: { cookie } } as never);
    const tokens = await client.authorizationCodeGrant(config, new URL(response.headers.get("location")!), {
      pkceCodeVerifier: verifier,
      expectedState: state,
    });
    const info = await client.fetchUserInfo(config, tokens.access_token, client.skipSubjectCheck);
    return { id: tokens.claims()!, info };
  }

  beforeAll(async () => {
    const [grafana] = await db.select().from(group).where(eq(group.slug, "tools:grafana"));
    const [rustrak] = await db.select().from(group).where(eq(group.slug, "tools:rustrak"));
    await db.insert(userGroup).values([
      { userId: member.id, groupId: grafana!.id },
      { userId: member.id, groupId: rustrak!.id },
    ]);
    await db.insert(passkey).values({
      id: randomUUID(),
      userId: member.id,
      publicKey: "test-public-key",
      credentialID: randomUUID(),
      counter: 0,
      deviceType: "singleDevice",
      backedUp: false,
    });
  });

  it.each(["totp", "backup_code", "passkey"])("goes to internal clients in the ID token and userinfo after a %s sign-in", async (authMethod) => {
    const { id, info } = await signInTo(true, await sessionCookie(member.id, authMethod));
    expect(id.groups).toEqual(["tools:grafana", "tools:rustrak"]);
    expect(info.groups).toEqual(["tools:grafana", "tools:rustrak"]);
  });

  it.each(["password", "social", undefined])("is left out after a %s sign-in, so tools fail closed", async (authMethod) => {
    const { id, info } = await signInTo(true, await sessionCookie(member.id, authMethod));
    expect(id.sub).toBe(member.id);
    expect(id).not.toHaveProperty("groups");
    expect(info).not.toHaveProperty("groups");
  });

  it("is left out once the account no longer has the factor the session signed in with", async () => {
    const totp = await sessionCookie(member.id, "totp");
    const withPasskey = await sessionCookie(member.id, "passkey");
    await db.update(user).set({ twoFactorEnabled: false }).where(eq(user.id, member.id));
    await db.delete(passkey).where(eq(passkey.userId, member.id));
    try {
      for (const cookie of [totp, withPasskey]) {
        const { id, info } = await signInTo(true, cookie);
        expect(id.sub).toBe(member.id);
        expect(id).not.toHaveProperty("groups");
        expect(info).not.toHaveProperty("groups");
      }
    } finally {
      await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, member.id));
    }
  });

  it("never goes to a client that is not internal", async () => {
    const { id, info } = await signInTo(false, await sessionCookie(member.id, "totp"));
    expect(id.sub).toBe(member.id);
    expect(id).not.toHaveProperty("groups");
    expect(info).not.toHaveProperty("groups");
  });
});
