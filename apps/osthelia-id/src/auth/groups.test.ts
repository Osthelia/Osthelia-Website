import { randomUUID } from "node:crypto";
import type { AdminOAuthClient, Group, GroupMember } from "@osthelia/id-contract";
import { hashPassword, makeSignature } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import * as client from "openid-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import type { Db } from "../db/index.ts";
import {
  account,
  accountActivity,
  group,
  oauthClient,
  oauthClientGroup,
  oauthRefreshToken,
  ostheliaAdmin,
  passkey,
  user,
  userGroup,
} from "../db/schema/index.ts";
import { createCredentialUser, createTestDatabase } from "../db/test-database.ts";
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

  async function signInTo(internal: boolean, cookie: string, scope = "openid profile") {
    const created = await instance.auth.api.adminCreateOAuthClient({
      body: { skip_consent: true, redirect_uris: [redirect], token_endpoint_auth_method: "none", application_type: "native", scope } as never,
      headers: new Headers({ cookie: admin.cookie, "x-forwarded-host": centralHost }),
    });
    if (internal) {
      await db.update(oauthClient).set({ internal }).where(eq(oauthClient.clientId, created.client_id));
      const [allowed] = await db.select().from(group).where(eq(group.slug, "tools:grafana"));
      await db.insert(oauthClientGroup).values({ clientId: created.client_id, groupId: allowed!.id });
    } else {
      await db.update(oauthClient).set({ openToAll: true }).where(eq(oauthClient.clientId, created.client_id));
    }
    const config = await client.discovery(new URL(issuer), created.client_id, undefined, client.None(), { [client.customFetch]: fetchApp });
    config[client.customFetch] = fetchApp;
    client.allowInsecureRequests(config);
    const verifier = client.randomPKCECodeVerifier();
    const state = client.randomState();
    const url = client.buildAuthorizationUrl(config, {
      redirect_uri: redirect,
      scope,
      state,
      code_challenge: await client.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
    });
    const response = await fetchApp(url.href, { headers: { cookie } } as never);
    const callback = new URL(response.headers.get("location")!);
    if (callback.pathname === "/error") return { refused: callback.searchParams.get("error") };
    const tokens = await client.authorizationCodeGrant(config, callback, {
      pkceCodeVerifier: verifier,
      expectedState: state,
    });
    const info = await client.fetchUserInfo(config, tokens.access_token, client.skipSubjectCheck);
    return { id: tokens.claims()!, info };
  }

  async function signedInTo(internal: boolean, cookie: string, scope?: string) {
    const result = await signInTo(internal, cookie, scope);
    if ("refused" in result) throw new Error(result.refused!);
    return result;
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
    const { id, info } = await signedInTo(true, await sessionCookie(member.id, authMethod));
    expect(id.groups).toEqual(["tools:grafana", "tools:rustrak"]);
    expect(info.groups).toEqual(["tools:grafana", "tools:rustrak"]);
  });

  it.each(["password", "social", undefined])("is refused after a %s sign-in, so tools fail closed", async (authMethod) => {
    expect(await signInTo(true, await sessionCookie(member.id, authMethod))).toEqual({ refused: "client_two_factor_required" });
  });

  it("is refused once the account no longer has the factor the session signed in with", async () => {
    const totp = await sessionCookie(member.id, "totp");
    const withPasskey = await sessionCookie(member.id, "passkey");
    await db.update(user).set({ twoFactorEnabled: false }).where(eq(user.id, member.id));
    await db.delete(passkey).where(eq(passkey.userId, member.id));
    try {
      for (const cookie of [totp, withPasskey]) {
        expect(await signInTo(true, cookie)).toEqual({ refused: "client_two_factor_required" });
      }
    } finally {
      await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, member.id));
    }
  });

  it("puts the email and name in the ID token only with their scopes", async () => {
    const [account] = await db.select().from(user).where(eq(user.id, member.id));
    const full = await signedInTo(true, await sessionCookie(member.id, "totp"), "openid profile email");
    expect(full.id).toMatchObject({ email: account!.email, name: account!.name, email_verified: true });

    const { id } = await signedInTo(true, await sessionCookie(member.id, "totp"), "openid");
    for (const claim of ["email", "email_verified", "name"]) expect(id).not.toHaveProperty(claim);
  });

  it("never goes to a client that is not internal", async () => {
    const { id, info } = await signedInTo(false, await sessionCookie(member.id, "totp"));
    expect(id.sub).toBe(member.id);
    expect(id).not.toHaveProperty("groups");
    expect(info).not.toHaveProperty("groups");
  });

  describe("restricted clients", () => {
    const adminRequest = (path: string, body: object) => send(`/o-id/admin/oauth-clients/${path}`, { cookie: admin.cookie, body });
    const groupId = async (slug: string) => (await db.select().from(group).where(eq(group.slug, slug)))[0]!.id;

    async function createClient(groups: string[], extra: object = {}) {
      const response = await adminRequest("create", {
        redirect_uris: [redirect],
        token_endpoint_auth_method: "none",
        application_type: "native",
        scope: "openid offline_access",
        skip_consent: true,
        allowed_group_ids: await Promise.all(groups.map(groupId)),
        ...extra,
      });
      expect(response.status).toBe(201);
      return ((await response.json()) as { client_id: string }).client_id;
    }

    async function authorizationQuery(clientId: string, verifier: string) {
      return new URLSearchParams({
        client_id: clientId,
        response_type: "code",
        redirect_uri: redirect,
        scope: "openid offline_access",
        state: "state",
        code_challenge: await client.calculatePKCECodeChallenge(verifier),
        code_challenge_method: "S256",
      }).toString();
    }

    const authorize = async (clientId: string, cookie: string, verifier = client.randomPKCECodeVerifier()) => {
      const response = await send(`/o-id/oauth2/authorize?${await authorizationQuery(clientId, verifier)}`, {
        cookie,
        headers: { "sec-fetch-mode": "navigate" },
      });
      return new URL(response.headers.get("location")!, issuer);
    };

    const token = (body: Record<string, string>) =>
      instance.app.request(
        `${issuer}/o-id/oauth2/token`,
        {
          method: "POST",
          body: new URLSearchParams(body).toString(),
          headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": `198.51.100.${++nextIp}, 10.0.0.4` },
        },
        proxy,
      );

    const errorPage = (code: string) => `${issuer}/error?error=${code}`;

    it("closes a client until it is opened or given groups", async () => {
      const clientId = await createClient([]);
      for (const userId of [member.id, admin.id]) {
        expect((await authorize(clientId, await sessionCookie(userId, "totp"))).href).toBe(errorPage("client_group_required"));
      }
    });

    it("never opens an internal client to every account", async () => {
      const body = { redirect_uris: [redirect], internal: true, open_to_all: true };
      const clients = await db.$count(oauthClient);
      expect((await adminRequest("create", body)).status).toBe(400);
      expect(await db.$count(oauthClient)).toBe(clients);

      const internal = await createClient([], { internal: true });
      expect((await adminRequest("update", { client_id: internal, update: { open_to_all: true } })).status).toBe(400);
      const open = await createClient([], { open_to_all: true });
      expect((await adminRequest("update", { client_id: open, update: { internal: true } })).status).toBe(400);
      const grouped = await createClient(["tools:grafana"]);
      expect((await adminRequest("update", { client_id: grouped, update: { open_to_all: true } })).status).toBe(400);

      // Even a stored contradiction stays closed.
      await db.update(oauthClient).set({ openToAll: true }).where(eq(oauthClient.clientId, internal));
      expect((await authorize(internal, await sessionCookie(member.id, "totp"))).href).toBe(errorPage("client_group_required"));
    });

    it("lets a member in with a strong session", async () => {
      const clientId = await createClient(["tools:grafana"]);
      const callback = await authorize(clientId, await sessionCookie(member.id, "totp"));
      expect(callback.searchParams.get("code")).toBeTruthy();
    });

    it("sends everyone else to the error page without a code", async () => {
      const clientId = await createClient(["tools:argocd"]);
      const outsider = await authorize(clientId, await sessionCookie(member.id, "totp"));
      expect(outsider.href).toBe(errorPage("client_group_required"));

      const grafana = await createClient(["tools:grafana"]);
      for (const authMethod of ["password", "social"]) {
        const weak = await authorize(grafana, await sessionCookie(member.id, authMethod));
        expect(weak.href).toBe(errorPage("client_two_factor_required"));
      }
    });

    it("refuses an accepted consent", async () => {
      const clientId = await createClient(["tools:argocd"], { skip_consent: false });
      const cookie = await sessionCookie(member.id, "totp");
      const consent = await authorize(clientId, cookie);
      expect(consent.pathname).toBe("/consent");
      const response = await send("/o-id/oauth2/consent", { cookie, body: { accept: true, oauth_query: consent.search.slice(1) } });
      expect(await response.json()).toMatchObject({ redirect: true, url: errorPage("client_group_required") });
    });

    it("refuses an authorization resumed after signing in", async () => {
      const clientId = await createClient(["tools:grafana"]);
      const password = "a long test password";
      const { id, email } = await createCredentialUser(db, password);
      const login = await authorize(clientId, "");
      expect(login.pathname).toBe("/login");
      const response = await send("/o-id/sign-in/email", { body: { email, password, oauth_query: login.search.slice(1) } });
      expect(await response.text()).toContain("error=client_group_required");
      expect(await db.$count(oauthRefreshToken, eq(oauthRefreshToken.userId, id))).toBe(0);
    });

    it("stops the refresh token once the member leaves the group", async () => {
      const clientId = await createClient(["tools:grafana"]);
      const verifier = client.randomPKCECodeVerifier();
      const callback = await authorize(clientId, await sessionCookie(member.id, "totp"), verifier);
      const exchanged = await token({
        grant_type: "authorization_code",
        client_id: clientId,
        code: callback.searchParams.get("code")!,
        code_verifier: verifier,
        redirect_uri: redirect,
      });
      expect(exchanged.status).toBe(200);
      const { refresh_token: refreshToken } = (await exchanged.json()) as { refresh_token: string };

      const grafana = await groupId("tools:grafana");
      expect((await api("/remove-member", admin, { group_id: grafana, user_id: member.id })).status).toBe(200);
      try {
        expect((await token({ grant_type: "refresh_token", client_id: clientId, refresh_token: refreshToken })).status).toBe(400);
        expect(await db.$count(oauthRefreshToken, eq(oauthRefreshToken.clientId, clientId))).toBe(0);
      } finally {
        await db.insert(userGroup).values({ userId: member.id, groupId: grafana });
      }
    });

    it("keeps offline access after sign-out, while the member has a factor", async () => {
      const clientId = await createClient(["tools:grafana"]);
      const verifier = client.randomPKCECodeVerifier();
      const cookie = await sessionCookie(member.id, "totp");
      const callback = await authorize(clientId, cookie, verifier);
      const exchanged = await token({
        grant_type: "authorization_code",
        client_id: clientId,
        code: callback.searchParams.get("code")!,
        code_verifier: verifier,
        redirect_uri: redirect,
      });
      const first = ((await exchanged.json()) as { refresh_token: string }).refresh_token;
      expect((await send("/o-id/sign-out", { cookie, body: {} })).status).toBe(200);

      const refresh = (refreshToken: string) => token({ grant_type: "refresh_token", client_id: clientId, refresh_token: refreshToken });
      const refreshed = await refresh(first);
      expect(refreshed.status).toBe(200);
      const second = ((await refreshed.json()) as { refresh_token: string }).refresh_token;

      await db.update(user).set({ twoFactorEnabled: false }).where(eq(user.id, member.id));
      await db.delete(passkey).where(eq(passkey.userId, member.id));
      try {
        expect(await (await refresh(second)).json()).toMatchObject({ error: "invalid_grant" });
      } finally {
        await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, member.id));
      }
    });

    it("refuses a code exchanged after the access is gone", async () => {
      const clientId = await createClient(["tools:grafana"]);
      const verifier = client.randomPKCECodeVerifier();
      const callback = await authorize(clientId, await sessionCookie(member.id, "totp"), verifier);
      expect((await adminRequest("update", { client_id: clientId, update: { allowed_group_ids: [await groupId("tools:argocd")] } })).status).toBe(200);
      const exchanged = await token({
        grant_type: "authorization_code",
        client_id: clientId,
        code: callback.searchParams.get("code")!,
        code_verifier: verifier,
        redirect_uri: redirect,
      });
      expect(await exchanged.json()).toMatchObject({ error: "invalid_grant" });
    });

    it("lists the allowed groups, refuses unknown ones and keeps a used group", async () => {
      const staging = await groupId("tools:staging");
      const clientId = await createClient(["tools:staging"]);
      const listed = (await (await send("/o-id/admin/oauth-clients", { cookie: admin.cookie })).json()) as AdminOAuthClient[];
      expect(listed.find((entry) => entry.client_id === clientId)?.allowed_group_ids).toEqual([staging]);

      const unknown = await adminRequest("update", { client_id: clientId, update: { allowed_group_ids: ["nope"] } });
      expect(await unknown.json()).toMatchObject({ code: "GROUP_NOT_FOUND" });
      expect(await (await api("/delete", admin, { group_id: staging })).json()).toMatchObject({ code: "GROUP_IN_USE" });

      expect((await adminRequest("update", { client_id: clientId, update: { allowed_group_ids: [], open_to_all: true } })).status).toBe(200);
      expect((await authorize(clientId, await sessionCookie(member.id, "password"))).searchParams.get("code")).toBeTruthy();
    });
  });
});
