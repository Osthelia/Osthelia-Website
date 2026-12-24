import { createHash } from "node:crypto";
import type { IssuerKeys } from "@osthelia/id-contract";
import { eq } from "drizzle-orm";
import { createLocalJWKSet, type JWK, jwtVerify } from "jose";
import * as client from "openid-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import type { Db } from "../db/index.ts";
import { jwks, oauthClient, ostheliaAdmin, session, site, user as userTable } from "../db/schema/index.ts";
import { createCredentialUser, createTestDatabase } from "../db/test-database.ts";
import { loadSites } from "./auth.ts";

const gcStats = "gc-stats.test";
const central = "auth.osthelia.test";
const issuer = `https://${central}`;
const nativeRedirect = "http://127.0.0.1/callback";
const serviceKey = "gc-stats-service-key";

let db: Db;
let drop: () => Promise<void>;
let server: ReturnType<typeof createApp>;

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  await db.insert(site).values({
    host: gcStats,
    slug: "gc-stats",
    name: "GC-Stats",
    homeUrl: `https://${gcStats}`,
    emailFrom: `no-reply@${gcStats}`,
    defaultLocale: "en",
    allowedRedirectOrigins: [`https://${gcStats}`],
    serviceKeyHash: createHash("sha256").update(serviceKey).digest("hex"),
    serviceScopes: [],
  });
  const sites = await loadSites(db);
  const centralUrl = new URL(issuer);
  server = createApp({
    db,
    sites,
    centralUrl,
    passkeyRpId: "osthelia.test",
    secret: "test-only-secret-0123456789abcdef0123456789",
    trustedProxies: ["10.0.0.0/8"],
    sendEmail: async () => {},
  });
});

afterAll(() => drop());

const proxy = { incoming: { socket: { remoteAddress: "10.0.0.5" } } } as never;

/** A request as a site's rewrite or the ingress forwards it, to the host in the URL. */
function send(url: string, init: RequestInit = {}) {
  const target = new URL(url);
  const headers = new Headers(init.headers);
  headers.set("x-forwarded-host", target.host);
  if (!headers.has("x-forwarded-for")) headers.set("x-forwarded-for", "192.0.2.10");
  return server.app.request(`http://osthelia-id:3000${target.pathname}${target.search}`, { ...init, headers }, proxy);
}

const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .filter((cookie) => !/max-age=0\b/i.test(cookie))
    .map((cookie) => cookie.split(";")[0])
    .join("; ");

const password = "test-password-1234";
let clients = 0;

/** A signed-in user on a host, with the session cookie for it. Each comes from its own address, below the rate limits. */
async function signIn(host: string, existing?: { email: string }) {
  const { email } = existing ?? (await createCredentialUser(db, password));
  const origin = `https://${host}`;
  const address = `198.51.100.${++clients}`;
  const response = await send(origin + "/o-id/sign-in/email", {
    method: "POST",
    headers: { origin, "x-forwarded-for": address, "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  expect(response.status).toBe(200);
  const { user } = (await response.json()) as { user: { id: string } };
  return { id: user.id, cookie: cookiesOf(response) };
}

const getSession = async (host: string, cookie: string) =>
  (await (await send(`https://${host}/o-id/get-session`, { headers: { cookie } })).json()) as {
    user: { id: string };
    session: { authMethod: string | null };
  } | null;

/** openid-client, talking to the app in this process. */
const fetchApp: client.CustomFetch = async (url, init) => send(url, init as RequestInit);
const options: client.DiscoveryRequestOptions = { [client.customFetch]: fetchApp };

async function discover(clientId: string, secret?: string) {
  const config = await client.discovery(new URL(issuer), clientId, secret, secret ? client.ClientSecretBasic(secret) : client.None(), options);
  config[client.customFetch] = fetchApp;
  client.allowInsecureRequests(config); // Only for the loopback redirect URI of the native app; the issuer is https.
  return config;
}

let admin: { id: string; cookie: string };
let user: { id: string; cookie: string };

beforeAll(async () => {
  admin = await signIn(central);
  await db.insert(ostheliaAdmin).values({ userId: admin.id });
  // Client management needs an admin session created with 2FA or a passkey, which the admin still has.
  await db.update(session).set({ authMethod: "totp" }).where(eq(session.userId, admin.id));
  await db.update(userTable).set({ twoFactorEnabled: true }).where(eq(userTable.id, admin.id));
  user = await signIn(central);
});

async function createClient(body: Record<string, unknown>) {
  const created = await server.auth.api.adminCreateOAuthClient({
    body: { skip_consent: true, ...body } as never,
    headers: new Headers({ cookie: admin.cookie, "x-forwarded-host": central }),
  });
  await db.update(oauthClient).set({ openToAll: true }).where(eq(oauthClient.clientId, created.client_id));
  return created;
}

/** Runs the authorization request in the user's browser and returns the redirect back to the client. */
async function authorize(config: client.Configuration, parameters: Record<string, string>, cookie = user.cookie) {
  const url = client.buildAuthorizationUrl(config, parameters);
  const response = await send(url.href, { headers: { cookie } });
  expect(response.status).toBe(302);
  return new URL(response.headers.get("location")!);
}

describe("discovery", () => {
  it("validates with a standard client and fixes the issuer", async () => {
    const config = await discover("discovery-test");
    const metadata = config.serverMetadata();

    expect(metadata.issuer).toBe(issuer);
    expect(metadata.authorization_endpoint).toBe(`${issuer}/o-id/oauth2/authorize`);
    expect(metadata.token_endpoint).toBe(`${issuer}/o-id/oauth2/token`);
    expect(metadata.code_challenge_methods_supported).toEqual(["S256"]);
    expect(((await (await send(metadata.jwks_uri!)).json()) as { keys: unknown[] }).keys.length).toBeGreaterThan(0);
  });

  it("is served at the root of the central host only", async () => {
    expect((await send(`https://${gcStats}/.well-known/openid-configuration`)).status).toBe(404);
    expect((await send(`${issuer}/.well-known/oauth-authorization-server`)).status).toBe(200);
  });

  it("answers OAuth routes on the central host only", async () => {
    expect((await send(`https://${gcStats}/o-id/oauth2/authorize?client_id=x`)).status).toBe(404);
    expect((await send(`https://${gcStats}/o-id/admin/oauth2/resources`)).status).toBe(404);
  });
});

describe("client management", () => {
  const create = (cookie: string) =>
    send(`${issuer}/o-id/oauth2/create-client`, {
      method: "POST",
      headers: { cookie, origin: issuer, "content-type": "application/json" },
      body: JSON.stringify({ redirect_uris: ["https://app.example.com/callback"] }),
    });

  it("is refused for a signed-in user who isn't an Osthelia admin", async () => {
    expect((await create(user.cookie)).status).toBe(401);
  });

  it("is allowed for Osthelia admins", async () => {
    expect((await create(admin.cookie)).status).toBe(201);
  });
});

describe("native apps (public clients)", () => {
  let config: client.Configuration;

  beforeAll(async () => {
    const created = await createClient({
      redirect_uris: [nativeRedirect],
      token_endpoint_auth_method: "none",
      application_type: "native",
      grant_types: ["authorization_code", "refresh_token"],
      scope: "openid profile offline_access",
    });
    config = await discover(created.client_id);
  });

  async function signInApp() {
    const verifier = client.randomPKCECodeVerifier();
    const state = client.randomState();
    // A desktop app listens on any free port; the registered loopback URI has none.
    const callback = await authorize(config, {
      redirect_uri: "http://127.0.0.1:49152/callback",
      scope: "openid offline_access",
      state,
      code_challenge: await client.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
    });
    return client.authorizationCodeGrant(config, callback, { pkceCodeVerifier: verifier, expectedState: state });
  }

  it("signs in with PKCE and gets a validated ID token", async () => {
    const tokens = await signInApp();

    expect(tokens.claims()).toMatchObject({ iss: issuer, sub: user.id, aud: config.clientMetadata().client_id });
    expect(tokens.refresh_token).toBeTruthy();
  });

  it("is refused without PKCE", async () => {
    const callback = await authorize(config, { redirect_uri: nativeRedirect, scope: "openid", state: "s" });

    expect(callback.searchParams.get("error")).toBe("invalid_request");
    expect(callback.searchParams.has("code")).toBe(false);
  });

  it("rotates refresh tokens, and a reused one revokes the whole family", async () => {
    const first = (await signInApp()).refresh_token!;
    const second = (await client.refreshTokenGrant(config, first)).refresh_token!;
    expect(second).not.toBe(first);
    const third = (await client.refreshTokenGrant(config, second)).refresh_token!;

    await expect(client.refreshTokenGrant(config, first)).rejects.toMatchObject({ error: "invalid_grant" });
    await expect(client.refreshTokenGrant(config, third)).rejects.toMatchObject({ error: "invalid_grant" });
  });
});

describe("confidential clients and audiences", () => {
  const api = "https://api.gc-stats.test";
  let config: client.Configuration;

  beforeAll(async () => {
    const created = await createClient({ redirect_uris: ["https://app.example.com/callback"], scope: "openid profile player link_player" });
    config = await discover(created.client_id, created.client_secret!);
    const headers = new Headers({ cookie: admin.cookie, "x-forwarded-host": central });
    await server.auth.api.adminCreateOAuthResource({ body: { identifier: api, name: "GC-Stats API" }, headers });
    await server.auth.api.adminLinkClientResource({ params: { identifier: api, client_id: created.client_id }, headers });
  });

  const signInClient = async (resource: string) => {
    const verifier = client.randomPKCECodeVerifier();
    const callback = await authorize(config, {
      redirect_uri: "https://app.example.com/callback",
      scope: "openid player link_player",
      code_challenge: await client.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
      resource,
    });
    return client.authorizationCodeGrant(config, callback, { pkceCodeVerifier: verifier, idTokenExpected: true }, { resource });
  };

  it("issues access tokens for the requested API only", async () => {
    const tokens = await signInClient(api);
    const [, payload] = tokens.access_token.split(".");
    const claims = JSON.parse(Buffer.from(payload!, "base64url").toString()) as { aud: string | string[]; iss: string };

    expect(claims.iss).toBe(issuer);
    expect([claims.aud].flat()).toContain(api);
  });

  it("can be checked by a site with the keys of the internal JWKS route", async () => {
    const tokens = await signInClient(api);
    const response = await server.internal.request("/internal/jwks", { headers: { authorization: `Bearer ${serviceKey}` } });
    const { issuer: issuedBy, keys } = (await response.json()) as IssuerKeys;

    expect(issuedBy).toBe(issuer);
    // Public keys only.
    expect(keys.every((key) => !("d" in key))).toBe(true);
    const { payload } = await jwtVerify(tokens.access_token, createLocalJWKSet({ keys: keys as JWK[] }), { issuer: issuedBy, audience: api, typ: "at+jwt" });
    expect(payload.scope).toBe("openid player link_player");
  });

  it("serves the internal JWKS route to sites only", async () => {
    const headers = (key: string) => ({ headers: { authorization: `Bearer ${key}` } });

    expect((await server.internal.request("/internal/jwks", headers("unknown-key"))).status).toBe(401);
    expect((await server.internal.request("/internal/jwks")).status).toBe(401);
    expect((await send(`https://${gcStats}/internal/jwks`, headers(serviceKey))).status).toBe(404);
  });

  it("refuses an API the client isn't linked to", async () => {
    await expect(signInClient("https://api.unknown.test")).rejects.toBeDefined();
  });
});

describe("signing keys", () => {
  it("rotate after 90 days and the old key stays in the JWKS", async () => {
    const before = ((await (await send(`${issuer}/o-id/jwks`)).json()) as { keys: { kid: string }[] }).keys;
    const day = 24 * 60 * 60 * 1000;
    await db.update(jwks).set({ createdAt: new Date(Date.now() - 91 * day), expiresAt: new Date(Date.now() - day) });

    // Signing a new token creates the next key.
    const created = await createClient({ redirect_uris: [nativeRedirect], token_endpoint_auth_method: "none", application_type: "native" });
    const native = await discover(created.client_id);
    const verifier = client.randomPKCECodeVerifier();
    const callback = await authorize(native, {
      redirect_uri: nativeRedirect,
      scope: "openid",
      code_challenge: await client.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
    });
    const tokens = await client.authorizationCodeGrant(native, callback, { pkceCodeVerifier: verifier });
    const after = ((await (await send(`${issuer}/o-id/jwks`)).json()) as { keys: { kid: string }[] }).keys;
    const kid = JSON.parse(Buffer.from(tokens.id_token!.split(".")[0]!, "base64url").toString()).kid as string;

    expect(after.map((key) => key.kid)).toEqual(expect.arrayContaining(before.map((key) => key.kid)));
    expect(before.map((key) => key.kid)).not.toContain(kid);
    expect(after.map((key) => key.kid)).toContain(kid);
  });
});

describe("signing out (site only)", () => {
  const site = `https://${gcStats}`;

  it("ends the site session only", async () => {
    const owner = await createCredentialUser(db, password);
    const signedIn = await signIn(gcStats, owner);
    const centralSession = await signIn(central, owner);

    const signOut = await send(`${site}/o-id/sign-out`, { method: "POST", headers: { cookie: signedIn.cookie, origin: site } });
    expect(signOut.status).toBe(200);

    expect(await getSession(gcStats, signedIn.cookie)).toBeNull();
    expect((await getSession(central, centralSession.cookie))?.user.id).toBe(centralSession.id);
  });
});

describe("what a session hands to page scripts", () => {
  it.each([gcStats, central])("on %s: no issuer-signed JWT and no raw session tokens", async (host) => {
    const { cookie } = await signIn(host);
    const sessionResponse = await send(`https://${host}/o-id/get-session`, { headers: { cookie } });
    expect(sessionResponse.status).toBe(200);
    expect(sessionResponse.headers.get("set-auth-jwt")).toBeNull();
    const body = (await sessionResponse.json()) as { session: Record<string, unknown> };
    expect(body.session.id).toEqual(expect.any(String));
    expect(body.session).not.toHaveProperty("token");

    expect((await send(`https://${host}/o-id/token`, { headers: { cookie } })).status).toBe(404);
    expect((await send(`https://${host}/o-id/list-sessions`, { headers: { cookie } })).status).toBe(404);
  });
});
