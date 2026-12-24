import { createHmac } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, type JWK, SignJWT } from "jose";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createOstheliaServer, ErrorCode, OstheliaError, type Profile, SESSION_COOKIE, type SessionResponse, WebhookHeader } from "./server.ts";

const serviceKey = "test-service-key";
const secretBytes = Buffer.from("a test webhook secret of 32 byte");
const webhookSecret = `whsec_${secretBytes.toString("base64")}`;

const profile: Profile = {
  id: "0b5a6a3e-5f43-4a26-9a1b-2b8c6f0f4f10",
  email: "ada@example.test",
  email_verified: true,
  name: "Ada",
  username: "ada",
  picture: null,
  pronouns: null,
  bio: null,
  socials: [],
  linked_accounts: [],
  organizations: [],
};
const sessionResponse: SessionResponse = { user: profile, session: { id: "session-1", expires_at: "2027-01-01T00:00:00.000Z" } };

// A stand-in for Osthelia ID's internal port. Each test sets how it answers.
type Received = { method: string; url: string; headers: IncomingMessage["headers"]; body: string };
let answer: (request: Received, response: ServerResponse) => void;
const received: Received[] = [];
let server: Server;
let internalUrl: string;

beforeAll(async () => {
  server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => (body += chunk));
    request.on("end", () => {
      const entry = { method: request.method!, url: request.url!, headers: request.headers, body };
      received.push(entry);
      answer(entry, response);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  internalUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

afterEach(() => {
  received.length = 0;
  vi.restoreAllMocks();
});

const json = (status: number, body: unknown) => (_: Received, response: ServerResponse) => {
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
};

const osthelia = () => createOstheliaServer({ internalUrl, serviceKey, webhookSecret });
const withCookie = (cookie: string) => new Headers({ cookie });
const signedIn = () => withCookie(`theme=dark; ${SESSION_COOKIE}=token.signature; other=1`);

describe("getSession", () => {
  it("sends only the session cookie and the service key, and returns the session", async () => {
    answer = json(200, sessionResponse);

    await expect(osthelia().getSession(signedIn())).resolves.toEqual(sessionResponse);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ method: "GET", url: "/internal/session" });
    expect(received[0]!.headers.cookie).toBe(`${SESSION_COOKIE}=token.signature`);
    expect(received[0]!.headers.authorization).toBe(`Bearer ${serviceKey}`);
  });

  it.each([
    ["no cookie header", new Headers()],
    ["other cookies only", withCookie("theme=dark; x__Host-osthelia.session_token=1")],
    ["an empty session cookie", withCookie(`${SESSION_COOKIE}=`)],
  ])("skips the call with %s", async (_, headers) => {
    answer = json(200, sessionResponse);

    await expect(osthelia().getSession(headers)).resolves.toBeNull();
    expect(received).toHaveLength(0);
  });

  it("asks once per request", async () => {
    answer = json(200, sessionResponse);
    const ostheliaServer = osthelia();
    const headers = signedIn();

    const sessions = await Promise.all([ostheliaServer.getSession(headers), ostheliaServer.getSession(headers)]);
    await ostheliaServer.getSession(headers);
    expect(sessions).toEqual([sessionResponse, sessionResponse]);
    expect(received).toHaveLength(1);

    await ostheliaServer.getSession(signedIn());
    expect(received).toHaveLength(2);
  });

  it("returns null when Osthelia ID has no session", async () => {
    answer = json(200, null);

    await expect(osthelia().getSession(signedIn())).resolves.toBeNull();
  });

  it.each([
    ["an error status", json(500, { code: ErrorCode.INTERNAL_SERVER_ERROR })],
    ["a refused key", json(401, { code: ErrorCode.INVALID_SERVICE_KEY })],
    ["a missing scope", json(403, { code: ErrorCode.MISSING_SCOPE })],
    ["an unreadable body", (_: Received, response: ServerResponse) => response.writeHead(200).end("<html>")],
    ["an unexpected body", json(200, { user: null })],
    ["a redirect", (_: Received, response: ServerResponse) => response.writeHead(302, { location: "http://example.test/" }).end()],
    ["a dropped connection", (_: Received, response: ServerResponse) => response.destroy()],
  ])("fails closed on %s", async (_, handler) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer = handler;

    await expect(osthelia().getSession(signedIn())).resolves.toBeNull();
  });

  it("logs a refused service key", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    answer = json(403, { code: ErrorCode.MISSING_SCOPE });

    await osthelia().getSession(signedIn());
    expect(log).toHaveBeenCalledWith(expect.stringContaining(ErrorCode.MISSING_SCOPE));
    expect(JSON.stringify(log.mock.calls)).not.toContain(serviceKey);
  });

  it("is signed out when the server is down", async () => {
    const down = createServer();
    await new Promise<void>((resolve) => down.listen(0, "127.0.0.1", resolve));
    const { port } = down.address() as AddressInfo;
    await new Promise((resolve) => down.close(resolve));

    const ostheliaServer = createOstheliaServer({ internalUrl: `http://127.0.0.1:${port}`, serviceKey });
    await expect(ostheliaServer.getSession(signedIn())).resolves.toBeNull();
  });

  it.each([
    ["doesn't answer", () => {}],
    ["stalls in the body", (_: Received, response: ServerResponse) => response.writeHead(200, { "content-type": "application/json" }).write("{")],
  ])("is signed out within 500 ms when the server %s", async (_, handler) => {
    answer = handler;

    const started = performance.now();
    await expect(osthelia().getSession(signedIn())).resolves.toBeNull();
    expect(performance.now() - started).toBeLessThan(1_000);
    server.closeAllConnections();
  });

  it("keeps a path in the internal URL", async () => {
    answer = json(200, sessionResponse);

    await createOstheliaServer({ internalUrl: `${internalUrl}/prefix/`, serviceKey }).getSession(signedIn());
    expect(received[0]!.url).toBe("/prefix/internal/session");
  });
});

describe("createOstheliaServer", () => {
  it.each([
    ["a missing service key", { internalUrl: "http://localhost", serviceKey: "" }],
    ["an invalid internal URL", { internalUrl: "osthelia-id:3000", serviceKey }],
    ["an internal URL with a query", { internalUrl: "http://osthelia-id:3000/?a=1", serviceKey }],
    ["an internal URL with a fragment", { internalUrl: "http://osthelia-id:3000/#a", serviceKey }],
    ["an internal URL with a user name", { internalUrl: "http://user@osthelia-id:3000", serviceKey }],
    ["an internal URL with a password", { internalUrl: "http://:secret@osthelia-id:3000", serviceKey }],
  ])("accepts %s on creation and refuses it on first use", async (_, options) => {
    const ostheliaServer = createOstheliaServer(options);

    await expect(ostheliaServer.getSession(signedIn())).rejects.toThrow(/internalUrl|serviceKey/);
    await expect(ostheliaServer.profiles.byIds([])).rejects.toThrow(/internalUrl|serviceKey/);
    await expect(ostheliaServer.admin.revokeSessions(profile.id)).rejects.toThrow(/internalUrl|serviceKey/);
    expect(received).toHaveLength(0);
  });

  it("accepts missing options on creation, as at build time", () => {
    const missing = { internalUrl: undefined, serviceKey: undefined, webhookSecret: undefined } as unknown as Parameters<typeof createOstheliaServer>[0];

    const ostheliaServer = createOstheliaServer(missing);
    expect(() => ostheliaServer.webhookHandler({})).not.toThrow();
  });

  it("doesn't need valid options for a request without a session cookie", async () => {
    await expect(createOstheliaServer({ internalUrl: "", serviceKey: "" }).getSession(new Headers())).resolves.toBeNull();
  });
});

describe("ensureSiteUser", () => {
  it("passes the user to the site's upsert and returns its result", async () => {
    const upsert = vi.fn(async (user: Profile) => ({ siteUserId: user.id }));

    await expect(osthelia().ensureSiteUser(sessionResponse, upsert)).resolves.toEqual({ siteUserId: profile.id });
    expect(upsert).toHaveBeenCalledWith(profile);
  });
});

describe("profiles and organizations", () => {
  it("looks up profiles with the service key", async () => {
    answer = json(200, { users: [profile] });

    await expect(osthelia().profiles.byIds([profile.id])).resolves.toEqual([profile]);
    expect(received[0]).toMatchObject({ method: "POST", url: "/internal/profiles", body: JSON.stringify({ ids: [profile.id] }) });
    expect(received[0]!.headers).toMatchObject({ authorization: `Bearer ${serviceKey}`, "content-type": "application/json" });
    expect(received[0]!.headers.cookie).toBeUndefined();
  });

  it("creates and updates organizations", async () => {
    const organization = {
      id: "42",
      slug: "team",
      name: "Team",
      logo: null,
      bio: null,
      socials: [],
      country_code: null,
      secondary_country_code: null,
      members: [],
    };
    answer = json(201, organization);
    const ostheliaServer = osthelia();

    await expect(ostheliaServer.organizations.create({ name: "Team", slug: "team", owner_user_id: profile.id })).resolves.toEqual(organization);
    answer = json(200, organization);
    await ostheliaServer.organizations.update("4/2", { logo: null });
    expect(received.map(({ method, url, body }) => [method, url, body])).toEqual([
      ["POST", "/internal/organizations", JSON.stringify({ name: "Team", slug: "team", owner_user_id: profile.id })],
      ["PATCH", "/internal/organizations/4%2F2", JSON.stringify({ logo: null })],
    ]);
  });

  it("adds, changes and removes organization members", async () => {
    const organization = { id: "42", members: [{ user_id: profile.id, role: "owner" }] };
    answer = json(200, organization);
    const ostheliaServer = osthelia();

    await expect(ostheliaServer.organizations.addMember("4/2", profile.id, "member")).resolves.toEqual(organization);
    await expect(ostheliaServer.organizations.updateMemberRole("4/2", "a/b", "owner")).resolves.toEqual(organization);
    await expect(ostheliaServer.organizations.removeMember("4/2", "a/b")).resolves.toEqual(organization);
    expect(received.map(({ method, url, body }) => [method, url, body])).toEqual([
      ["POST", "/internal/organizations/4%2F2/members", JSON.stringify({ user_id: profile.id, role: "member" })],
      ["PATCH", "/internal/organizations/4%2F2/members/a%2Fb", JSON.stringify({ role: "owner" })],
      ["DELETE", "/internal/organizations/4%2F2/members/a%2Fb", ""],
    ]);
    expect(received[2]!.headers["content-type"]).toBeUndefined();
  });

  it("throws when the last owner would leave", async () => {
    answer = json(409, { code: ErrorCode.ORGANIZATION_OWNERSHIP_REQUIRED, message: "An organization needs an owner" });

    await expect(osthelia().organizations.removeMember("42", profile.id)).rejects.toMatchObject({
      status: 409,
      code: ErrorCode.ORGANIZATION_OWNERSHIP_REQUIRED,
    });
  });

  it("revokes a user's sessions", async () => {
    answer = json(200, { success: true });

    await expect(osthelia().admin.revokeSessions("a/b")).resolves.toBeUndefined();
    expect(received[0]).toMatchObject({ method: "POST", url: "/internal/users/a%2Fb/revoke-sessions", body: "" });
    expect(received[0]!.headers.authorization).toBe(`Bearer ${serviceKey}`);
  });

  it("throws when revoking the sessions of a user the site doesn't know", async () => {
    answer = json(404, { code: ErrorCode.USER_NOT_FOUND, message: "User not found" });

    await expect(osthelia().admin.revokeSessions(profile.id)).rejects.toMatchObject({ status: 404, code: ErrorCode.USER_NOT_FOUND });
  });

  it("throws the contract error", async () => {
    answer = json(409, { code: ErrorCode.ORGANIZATION_SLUG_ALREADY_TAKEN, message: "The slug is already taken" });

    const error = await osthelia()
      .organizations.update("42", { slug: "taken" })
      .catch((error: unknown) => error);
    expect(error).toBeInstanceOf(OstheliaError);
    expect(error).toMatchObject({ status: 409, code: ErrorCode.ORGANIZATION_SLUG_ALREADY_TAKEN, message: "The slug is already taken" });
  });

  it("throws an unknown error without a body", async () => {
    answer = (_, response) => response.writeHead(502).end();

    await expect(osthelia().profiles.byIds([])).rejects.toMatchObject({ status: 502, code: ErrorCode.UNKNOWN_ERROR });
  });
});

describe("webhookHandler", () => {
  let counter = 0;
  const now = () => Math.floor(Date.now() / 1000);

  // Signs like Osthelia ID does.
  function delivery({
    id = `delivery-${++counter}`,
    timestamp = now(),
    body = JSON.stringify({ type: "user.deleted", occurred_at: "2026-12-20T12:00:00.000Z", data: { user_id: profile.id } }),
    key = secretBytes,
  } = {}) {
    const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
    return { id, timestamp, body, signature: `v1,${signature}` };
  }

  const send = (handler: (request: Request) => Promise<Response>, { id, timestamp, body, signature }: ReturnType<typeof delivery>) =>
    handler(
      new Request("https://gc-stats.test/api/osthelia/webhook", {
        method: "POST",
        headers: { [WebhookHeader.ID]: id, [WebhookHeader.TIMESTAMP]: String(timestamp), [WebhookHeader.SIGNATURE]: signature },
        body,
      }),
    );

  it("runs the handler for a valid delivery", async () => {
    const onUserDeleted = vi.fn();
    const onUserUpdated = vi.fn();

    const response = await send(osthelia().webhookHandler({ onUserDeleted, onUserUpdated }), delivery());
    expect(response.status).toBe(200);
    expect(onUserDeleted).toHaveBeenCalledWith(
      { user_id: profile.id },
      { type: "user.deleted", occurred_at: "2026-12-20T12:00:00.000Z", data: { user_id: profile.id } },
    );
    expect(onUserUpdated).not.toHaveBeenCalled();
  });

  it("accepts one of several signatures", async () => {
    const onUserDeleted = vi.fn();
    const valid = delivery();

    const response = await send(osthelia().webhookHandler({ onUserDeleted }), { ...valid, signature: `v1,${"A".repeat(44)} ${valid.signature}` });
    expect(response.status).toBe(200);
    expect(onUserDeleted).toHaveBeenCalledOnce();
  });

  it.each([
    ["a changed body", (valid: ReturnType<typeof delivery>) => ({ ...valid, body: valid.body.replace(profile.id, "someone-else") })],
    ["a changed ID", (valid: ReturnType<typeof delivery>) => ({ ...valid, id: "other" })],
    ["a changed timestamp", (valid: ReturnType<typeof delivery>) => ({ ...valid, timestamp: valid.timestamp - 1 })],
    ["another key", () => delivery({ key: Buffer.from("not the site's secret, 32 bytes!") })],
    ["another version", (valid: ReturnType<typeof delivery>) => ({ ...valid, signature: valid.signature.replace("v1,", "v2,") })],
    ["no signature", (valid: ReturnType<typeof delivery>) => ({ ...valid, signature: "" })],
    ["a garbled signature", (valid: ReturnType<typeof delivery>) => ({ ...valid, signature: "v1,!!!" })],
  ])("rejects a delivery with %s", async (_, tamper) => {
    const onUserDeleted = vi.fn();

    const response = await send(osthelia().webhookHandler({ onUserDeleted }), tamper(delivery()));
    expect([400, 401]).toContain(response.status);
    expect(onUserDeleted).not.toHaveBeenCalled();
  });

  it.each([
    ["too old", -301],
    ["too far ahead", 301],
  ])("rejects a timestamp %s", async (_, offset) => {
    const onUserDeleted = vi.fn();

    const response = await send(osthelia().webhookHandler({ onUserDeleted }), delivery({ timestamp: now() + offset }));
    expect(response.status).toBe(400);
    expect(onUserDeleted).not.toHaveBeenCalled();
  });

  it.each(["", "12.5", "-1", "1e9", "99999999999999"])("rejects the timestamp %j", async (timestamp) => {
    const response = await send(osthelia().webhookHandler({}), { ...delivery(), timestamp: timestamp as unknown as number });
    expect(response.status).toBe(400);
  });

  it("runs a repeated delivery only once", async () => {
    const onUserDeleted = vi.fn();
    const handler = osthelia().webhookHandler({ onUserDeleted });
    const original = delivery();

    expect((await send(handler, original)).status).toBe(200);
    expect((await send(handler, original)).status).toBe(200);
    // Same ID, newly signed with a fresh timestamp: still the same delivery.
    expect((await send(handler, delivery({ id: original.id }))).status).toBe(200);
    expect(onUserDeleted).toHaveBeenCalledOnce();
  });

  it("asks for a retry of a delivery that is still running", async () => {
    let finish!: () => void;
    const onUserDeleted = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const handler = osthelia().webhookHandler({ onUserDeleted });
    const original = delivery();

    const first = send(handler, original);
    await vi.waitFor(() => expect(onUserDeleted).toHaveBeenCalled());
    expect((await send(handler, original)).status).toBe(409);
    finish();
    expect((await first).status).toBe(200);
    expect(onUserDeleted).toHaveBeenCalledOnce();
  });

  it("forgets a delivery once its timestamp is too old", async () => {
    const onUserDeleted = vi.fn();
    const handler = osthelia().webhookHandler({ onUserDeleted });
    const original = delivery();
    await send(handler, original);

    vi.useFakeTimers({ now: Date.now() + 301_000, toFake: ["Date"] });
    try {
      expect((await send(handler, original)).status).toBe(400);
      expect((await send(handler, delivery({ id: original.id }))).status).toBe(200);
      expect(onUserDeleted).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("remembers a delivery until its newest signed copy is too old", async () => {
    const onUserDeleted = vi.fn();
    const handler = osthelia().webhookHandler({ onUserDeleted });
    const first = delivery({ timestamp: now() - 200 });
    expect((await send(handler, first)).status).toBe(200);
    // A retry, signed later, after the first copy was handled.
    const retry = delivery({ id: first.id });
    expect((await send(handler, retry)).status).toBe(200);

    // The first copy's entry would have expired by now; the retry's copy can still be replayed.
    vi.useFakeTimers({ now: Date.now() + 150_000, toFake: ["Date"] });
    try {
      expect((await send(handler, retry)).status).toBe(200);
      expect(onUserDeleted).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a body over 1 MiB by its declared length, without reading it", async () => {
    const onUserDeleted = vi.fn();
    const { id, timestamp, body, signature } = delivery();
    const request = new Request("https://gc-stats.test/api/osthelia/webhook", {
      method: "POST",
      headers: {
        [WebhookHeader.ID]: id,
        [WebhookHeader.TIMESTAMP]: String(timestamp),
        [WebhookHeader.SIGNATURE]: signature,
        "content-length": String(1024 * 1024 + 1),
      },
      body,
    });

    expect((await osthelia().webhookHandler({ onUserDeleted })(request)).status).toBe(413);
    expect(request.bodyUsed).toBe(false);
    expect(onUserDeleted).not.toHaveBeenCalled();
  });

  it("refuses a body over 1 MiB as it is read", async () => {
    const onUserDeleted = vi.fn();
    const large = delivery({ body: JSON.stringify({ type: "user.deleted", data: { user_id: profile.id }, padding: "x".repeat(1024 * 1024) }) });

    expect((await send(osthelia().webhookHandler({ onUserDeleted }), large)).status).toBe(413);
    expect(onUserDeleted).not.toHaveBeenCalled();
  });

  it("refuses a streamed body over 1 MiB without a length and stops reading it", async () => {
    const { id, timestamp, signature } = delivery();
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(64 * 1024));
      },
    });
    const request = new Request("https://gc-stats.test/api/osthelia/webhook", {
      method: "POST",
      headers: { [WebhookHeader.ID]: id, [WebhookHeader.TIMESTAMP]: String(timestamp), [WebhookHeader.SIGNATURE]: signature },
      body,
      duplex: "half",
    } as RequestInit);
    expect(request.headers.get("content-length")).toBeNull();

    expect((await osthelia().webhookHandler({})(request)).status).toBe(413);
    expect(pulled).toBeLessThan(40);
  });

  it("accepts a body just under 1 MiB", async () => {
    const onUserDeleted = vi.fn();
    const prefix = JSON.stringify({ type: "user.deleted", data: { user_id: profile.id }, padding: "" });
    const padding = "x".repeat(1024 * 1024 - prefix.length);

    const response = await send(
      osthelia().webhookHandler({ onUserDeleted }),
      delivery({ body: JSON.stringify({ type: "user.deleted", data: { user_id: profile.id }, padding }) }),
    );
    expect(response.status).toBe(200);
    expect(onUserDeleted).toHaveBeenCalledOnce();
  });

  it("answers 500 and takes the retry when a handler throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onUserDeleted = vi.fn().mockRejectedValueOnce(new Error("database down"));
    const handler = osthelia().webhookHandler({ onUserDeleted });
    const original = delivery();

    expect((await send(handler, original)).status).toBe(500);
    expect((await send(handler, delivery({ id: original.id }))).status).toBe(200);
    expect(onUserDeleted).toHaveBeenCalledTimes(2);
  });

  it("acknowledges events without a handler and unknown events", async () => {
    const handler = osthelia().webhookHandler({});

    expect((await send(handler, delivery())).status).toBe(200);
    expect((await send(handler, delivery({ body: JSON.stringify({ type: "something.new", data: {} }) }))).status).toBe(200);
    expect((await send(handler, delivery({ body: JSON.stringify({ type: "toString", data: {} }) }))).status).toBe(200);
  });

  it("calls the handler for each event type", async () => {
    const onOrganizationMemberRoleChanged = vi.fn();
    const data = { organization: { id: "42" }, user_id: profile.id };

    await send(
      osthelia().webhookHandler({ onOrganizationMemberRoleChanged }),
      delivery({ body: JSON.stringify({ type: "organization.member.role_changed", data }) }),
    );
    // A delivery queued before events had `occurred_at` still reaches the handler.
    expect(onOrganizationMemberRoleChanged).toHaveBeenCalledWith(data, { type: "organization.member.role_changed", data });
  });

  it.each(["not json", "null", JSON.stringify({ type: "user.deleted" }), JSON.stringify({ data: {} })])("rejects the signed body %j", async (body) => {
    expect((await send(osthelia().webhookHandler({}), delivery({ body }))).status).toBe(400);
  });

  it.each([undefined, "", "secret", "whsec_", "whsec_!!!"])("refuses the webhook secret %j on the first delivery", async (secret) => {
    const onUserDeleted = vi.fn();
    const handler = createOstheliaServer({ internalUrl, serviceKey, webhookSecret: secret }).webhookHandler({ onUserDeleted });

    await expect(send(handler, delivery())).rejects.toThrow(/webhookSecret/);
    expect(onUserDeleted).not.toHaveBeenCalled();
  });
});

describe("verifyAccessToken", () => {
  const issuer = "https://auth.osthelia.test";
  const audience = "https://api.gc-stats.test";
  const userId = profile.id;
  let signingKey: CryptoKey;
  let publicKey: JWK;

  beforeAll(async () => {
    const pair = await generateKeyPair("EdDSA");
    signingKey = pair.privateKey;
    publicKey = { ...(await exportJWK(pair.publicKey)), kid: "key-1", alg: "EdDSA" };
  });

  const sign = (claims: Record<string, unknown> = {}, { kid = "key-1", key = signingKey, typ = "at+jwt" } = {}) =>
    new SignJWT({
      sub: userId,
      aud: audience,
      iss: issuer,
      client_id: "client-1",
      scope: "openid player",
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...claims,
    })
      .setProtectedHeader({ alg: "EdDSA", kid, typ })
      .setIssuedAt()
      .sign(key);
  const servesKeys = (keys: JWK[] = [publicKey]) => (answer = json(200, { issuer, keys }));

  it("returns the claims of a valid token, fetching the keys once with the service key", async () => {
    servesKeys();
    const ostheliaServer = osthelia();

    await expect(ostheliaServer.verifyAccessToken(await sign(), { audience })).resolves.toMatchObject({
      sub: userId,
      scope: "openid player",
      client_id: "client-1",
    });
    await expect(ostheliaServer.verifyAccessToken(await sign(), { audience })).resolves.not.toBeNull();
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ method: "GET", url: "/internal/jwks", headers: { authorization: `Bearer ${serviceKey}` } });
  });

  it.each([
    ["for another API", { aud: "https://api.other.test" }, {}],
    ["from another issuer", { iss: "https://evil.test" }, {}],
    ["that has expired", { exp: Math.floor(Date.now() / 1000) - 60 }, {}],
    ["that is an ID token", {}, { typ: "JWT" }],
    ["without scopes", { scope: undefined }, {}],
    ["of a client, for no user", { sub: "client-1" }, {}],
  ])("refuses a token %s", async (_, claims, header) => {
    servesKeys();

    await expect(osthelia().verifyAccessToken(await sign(claims, header), { audience })).resolves.toBeNull();
  });

  it("refuses a token signed with another key, or that isn't a JWT", async () => {
    servesKeys();
    const { privateKey } = await generateKeyPair("EdDSA");
    const ostheliaServer = osthelia();

    await expect(ostheliaServer.verifyAccessToken(await sign({}, { key: privateKey }), { audience })).resolves.toBeNull();
    await expect(ostheliaServer.verifyAccessToken("not.a.token", { audience })).resolves.toBeNull();
  });

  it("fetches the keys again for a new key, at most every 30 seconds", async () => {
    servesKeys();
    const ostheliaServer = osthelia();
    await ostheliaServer.verifyAccessToken(await sign(), { audience });
    const rotated = await generateKeyPair("EdDSA");
    servesKeys([publicKey, { ...(await exportJWK(rotated.publicKey)), kid: "key-2", alg: "EdDSA" }]);
    const signedWithNewKey = await sign({}, { kid: "key-2", key: rotated.privateKey });

    await expect(ostheliaServer.verifyAccessToken(signedWithNewKey, { audience })).resolves.toBeNull();
    expect(received).toHaveLength(1);

    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 31_000);
    await expect(ostheliaServer.verifyAccessToken(signedWithNewKey, { audience })).resolves.toMatchObject({ sub: userId });
    expect(received).toHaveLength(2);
  });

  it("refuses tokens while the keys can't be fetched, and tries again with the next token", async () => {
    answer = json(503, { code: ErrorCode.UNKNOWN_ERROR, message: "Down" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const ostheliaServer = osthelia();

    await expect(ostheliaServer.verifyAccessToken(await sign(), { audience })).resolves.toBeNull();
    servesKeys();
    await expect(ostheliaServer.verifyAccessToken(await sign(), { audience })).resolves.toMatchObject({ sub: userId });
    expect(received).toHaveLength(2);
  });
});
