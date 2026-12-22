import { createHash, generateKeyPairSync, type KeyObject, randomBytes, randomUUID, sign } from "node:crypto";
import { hashPassword, makeSignature } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import type { Db } from "../db/index.ts";
import { account, accountActivity, passkey as passkeyTable, session as sessionTable, site, user as userTable } from "../db/schema/index.ts";
import { createTestDatabase } from "../db/test-database.ts";
import { type AuthConfig, loadSites } from "./auth.ts";

const rpId = "osthelia.test";
// A site outside the passkey domain (a related origin), a site inside it, and the central host.
const gcStats = "gc-stats.test";
const osthelia = "osthelia.test";
const central = "auth.osthelia.test";
const secret = "test-only-secret-0123456789abcdef0123456789";
const sessionCookie = "__Host-osthelia.session_token";

let db: Db;
let drop: () => Promise<void>;
let config: AuthConfig;
let instance: ReturnType<typeof createApp>;

const testSite = (host: string, slug: string) => ({ host, slug, name: slug, homeUrl: `https://${host}`, emailFrom: `no-reply@${host}`, defaultLocale: "en" });

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  await db.insert(site).values([testSite(gcStats, "gc-stats"), testSite(osthelia, "osthelia")]);
  config = {
    db,
    sites: await loadSites(db),
    centralUrl: new URL(`https://${central}`),
    passkeyRpId: rpId,
    secret,
    trustedProxies: ["10.0.0.0/8"],
    sendEmail: async () => {},
  };
  instance = createApp(config);
});

afterAll(() => drop());

// Every browser is its own client, so rate limits never bite.
let clients = 0;

interface RegisterOptions {
  rp: { id: string; name: string };
  user: { id: string };
  challenge: string;
}
interface AuthenticateOptions {
  rpId: string;
  challenge: string;
}
interface Passkey {
  id: string;
  name: string;
  credentialID: string;
}
interface SignInResult {
  session: { userId: string; token: string };
  code?: string;
}

/** A browser on one host: keeps its host-only cookies and sends requests through that host's /o-id. */
class Browser {
  cookies = new Map<string, string>();
  readonly client = `198.51.100.${++clients}`;
  readonly host: string;
  constructor(host: string) {
    this.host = host;
  }

  async request<Data>(path: string, body?: unknown) {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await instance.app.request(
      `http://osthelia-id:3000/o-id${path}`,
      {
        method: body === undefined ? "GET" : "POST",
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: {
          "x-forwarded-host": this.host,
          "x-forwarded-for": this.client,
          ...(body !== undefined && { "content-type": "application/json", origin: `https://${this.host}` }),
          ...(cookie && { cookie }),
        },
      },
      { incoming: { socket: { remoteAddress: "10.0.0.5" } } } as never,
    );
    for (const header of response.headers.getSetCookie()) {
      const [pair = ""] = header.split(";");
      const index = pair.indexOf("=");
      this.cookies.set(pair.slice(0, index), pair.slice(index + 1));
    }
    return { status: response.status, data: (await response.json().catch(() => null)) as Data };
  }
}

/** A user signed in on `host` through a session created outside any sign-in. */
async function signedIn(host: string, emailVerified = true) {
  const ctx = await instance.auth.$context;
  const [user] = await db
    .insert(userTable)
    .values({ id: randomUUID(), email: `${randomUUID()}@example.test`, name: "Test", emailVerified })
    .returning();
  const siteId = config.sites.find((site) => site.host === host)?.id ?? null;
  const session = await ctx.internalAdapter.createSession(user!.id, false, { siteId });
  const browser = new Browser(host);
  browser.cookies.set(sessionCookie, encodeURIComponent(`${session.token}.${await makeSignature(session.token, secret)}`));
  return { user: user!, browser };
}

// The test authenticator uses ES256 with no attestation. Browsers enforce RP ID eligibility.
const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest();
const base64url = (data: Buffer | string) => Buffer.from(data).toString("base64url");

// Just enough CBOR for an attestation object and a COSE key.
type Cbor = number | string | Buffer | Map<Cbor, Cbor>;
function cborHead(major: number, length: number) {
  if (length < 24) return Buffer.from([(major << 5) | length]);
  if (length < 256) return Buffer.from([(major << 5) | 24, length]);
  return Buffer.from([(major << 5) | 25, length >> 8, length & 255]);
}
function cbor(value: Cbor): Buffer {
  if (typeof value === "number") return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);
  if (typeof value === "string") return Buffer.concat([cborHead(3, Buffer.byteLength(value)), Buffer.from(value)]);
  if (Buffer.isBuffer(value)) return Buffer.concat([cborHead(2, value.length), value]);
  return Buffer.concat([cborHead(5, value.size), ...[...value].flatMap(([key, item]) => [cbor(key), cbor(item)])]);
}

const userPresent = 0x01;
const userVerified = 0x04;
const attestedData = 0x40;
const counterBytes = (counter: number) => Buffer.from([counter >>> 24, (counter >>> 16) & 255, (counter >>> 8) & 255, counter & 255]);

interface Credential {
  id: Buffer;
  rpId: string;
  privateKey: KeyObject;
  userHandle: string;
  counter: number;
}

/** navigator.credentials.create(): a new passkey for the RP ID in the options, used from `origin`. */
function createCredential(options: RegisterOptions, origin: string) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const credential: Credential = { id: randomBytes(16), rpId: options.rp.id, privateKey, userHandle: options.user.id, counter: 0 };
  const coseKey = cbor(
    new Map<Cbor, Cbor>([
      [1, 2], // kty: EC2
      [3, -7], // alg: ES256
      [-1, 1], // crv: P-256
      [-2, Buffer.from(jwk.x!, "base64url")],
      [-3, Buffer.from(jwk.y!, "base64url")],
    ]),
  );
  const authData = Buffer.concat([
    sha256(credential.rpId),
    Buffer.from([userPresent | userVerified | attestedData]),
    counterBytes(0),
    Buffer.alloc(16), // AAGUID
    Buffer.from([0, credential.id.length]),
    credential.id,
    coseKey,
  ]);
  const attestationObject = cbor(
    new Map<Cbor, Cbor>([
      ["fmt", "none"],
      ["attStmt", new Map()],
      ["authData", authData],
    ]),
  );
  const clientDataJSON = JSON.stringify({ type: "webauthn.create", challenge: options.challenge, origin, crossOrigin: false });
  const response = {
    id: base64url(credential.id),
    rawId: base64url(credential.id),
    type: "public-key",
    authenticatorAttachment: "platform",
    clientExtensionResults: {},
    response: { clientDataJSON: base64url(clientDataJSON), attestationObject: base64url(attestationObject), transports: ["internal"] },
  };
  return { credential, response };
}

/** navigator.credentials.get(): signs the challenge with the credential, for the RP ID it was made for. */
function assertion(credential: Credential, options: { challenge: string }, origin: string) {
  credential.counter += 1;
  const authData = Buffer.concat([sha256(credential.rpId), Buffer.from([userPresent | userVerified]), counterBytes(credential.counter)]);
  const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: options.challenge, origin, crossOrigin: false }));
  const signature = sign("sha256", Buffer.concat([authData, sha256(clientDataJSON)]), credential.privateKey);
  return {
    id: base64url(credential.id),
    rawId: base64url(credential.id),
    type: "public-key",
    authenticatorAttachment: "platform",
    clientExtensionResults: {},
    response: {
      clientDataJSON: base64url(clientDataJSON),
      authenticatorData: base64url(authData),
      signature: base64url(signature),
      userHandle: credential.userHandle,
    },
  };
}

/** Registers a passkey from the browser's host. `rpIdOverride` makes the authenticator use another RP ID. */
async function register(browser: Browser, { origin = `https://${browser.host}`, rpIdOverride }: { origin?: string; rpIdOverride?: string } = {}) {
  const options = await browser.request<RegisterOptions>("/passkey/generate-register-options");
  expect(options.status).toBe(200);
  const rp = { ...options.data.rp, id: rpIdOverride ?? options.data.rp.id };
  const { credential, response } = createCredential({ ...options.data, rp }, origin);
  const verified = await browser.request("/passkey/verify-registration", { response, name: "Laptop" });
  return { options: options.data, credential, verified };
}

async function signIn(browser: Browser, credential: Credential, origin = `https://${browser.host}`) {
  const options = await browser.request<AuthenticateOptions>("/passkey/generate-authenticate-options");
  expect(options.status).toBe(200);
  return browser.request<SignInResult>("/passkey/verify-authentication", { response: assertion(credential, options.data, origin) });
}

describe("passkey domain", () => {
  it.each([gcStats, osthelia, central])("offers the configured domain and name on %s", async (host) => {
    const { browser } = await signedIn(host);
    const { data } = await browser.request<RegisterOptions>("/passkey/generate-register-options");
    expect(data.rp).toEqual({ id: rpId, name: "Osthelia" });

    const options = await new Browser(host).request<AuthenticateOptions>("/passkey/generate-authenticate-options");
    expect(options.data.rpId).toBe(rpId);
  });

  it("must be the central host or a parent of it, or the server refuses to start", () => {
    for (const passkeyRpId of [central, rpId]) expect(() => createApp({ ...config, passkeyRpId })).not.toThrow();
    for (const passkeyRpId of [gcStats, "other.osthelia.test", "sthelia.test", "evil.test"]) {
      expect(() => createApp({ ...config, passkeyRpId }), passkeyRpId).toThrow(/passkey domain/);
    }
  });
});

describe("register and sign in", () => {
  it.each([gcStats, osthelia, central])("a passkey registered on %s signs in on every site and the central host", async (host) => {
    const { user, browser } = await signedIn(host);
    const { credential, verified } = await register(browser);
    expect(verified.status, JSON.stringify(verified.data)).toBe(200);

    for (const signInHost of [gcStats, osthelia, central]) {
      const fresh = new Browser(signInHost);
      const result = await signIn(fresh, credential);
      expect(result.status, `${signInHost}: ${JSON.stringify(result.data)}`).toBe(200);
      expect(result.data.session.userId).toBe(user.id);
      expect((await fresh.request<{ user: { id: string } }>("/get-session")).data.user.id, signInHost).toBe(user.id);
    }
  });

  it("records passkey as the sign-in method", async () => {
    const { browser, user } = await signedIn(gcStats);
    const { credential } = await register(browser);

    const result = await signIn(new Browser(gcStats), credential);

    const [row] = await db.select({ authMethod: sessionTable.authMethod }).from(sessionTable).where(eq(sessionTable.token, result.data.session.token));
    expect(row).toEqual({ authMethod: "passkey" });
    expect(await db.select().from(accountActivity).where(eq(accountActivity.userId, user.id))).toMatchObject([{ type: "login", actorUserId: user.id }]);
  });

  it("refuses a registration from an origin outside the domain and its related origins", async () => {
    const { user, browser } = await signedIn(gcStats);

    const { verified } = await register(browser, { origin: "https://evil.test" });

    expect(verified.status).toBe(400);
    expect(await db.$count(passkeyTable, eq(passkeyTable.userId, user.id))).toBe(0);
  });

  it("refuses a sign-in from an origin outside the domain and its related origins", async () => {
    const { browser } = await signedIn(gcStats);
    const { credential } = await register(browser);
    const failed = eq(accountActivity.type, "login.failed");
    const prior = await db.$count(accountActivity, failed);

    const result = await signIn(new Browser(gcStats), credential, "https://evil.test");

    expect(result.status).toBe(400);
    expect(result.data.code).toBe("AUTHENTICATION_FAILED");
    expect(await db.$count(accountActivity, failed)).toBe(prior + 1);
  });

  it("refuses passkeys of another domain", async () => {
    const { user, browser } = await signedIn(gcStats);
    // A passkey the browser made for gc-stats.test itself, as a host outside the domain would ask for.
    const { verified } = await register(browser, { rpIdOverride: gcStats });
    expect(verified.status).toBe(400);
    expect(await db.$count(passkeyTable, eq(passkeyTable.userId, user.id))).toBe(0);

    // A stored passkey that signs for another domain can't sign in either.
    const { credential } = await register(browser);
    const result = await signIn(new Browser(gcStats), { ...credential, rpId: gcStats });
    expect(result.status).toBe(400);
  });

  it("refuses a replayed sign-in", async () => {
    const { browser } = await signedIn(osthelia);
    const { credential } = await register(browser);
    const fresh = new Browser(osthelia);
    const options = await fresh.request<AuthenticateOptions>("/passkey/generate-authenticate-options");
    const response = assertion(credential, options.data, `https://${osthelia}`);

    expect((await fresh.request("/passkey/verify-authentication", { response })).status).toBe(200);
    expect((await fresh.request("/passkey/verify-authentication", { response })).status).toBe(400);
  });
});

describe("unconfirmed email", () => {
  it("can't register a passkey until the email is confirmed", async () => {
    const { user, browser } = await signedIn(gcStats, false);
    const refused = await browser.request<{ code: string }>("/passkey/generate-register-options");
    expect(refused).toMatchObject({ status: 403, data: { code: "EMAIL_NOT_VERIFIED" } });

    // Options fetched while the email was confirmed don't help once it no longer is.
    await db.update(userTable).set({ emailVerified: true }).where(eq(userTable.id, user.id));
    const options = await browser.request<RegisterOptions>("/passkey/generate-register-options");
    expect(options.status).toBe(200);
    await db.update(userTable).set({ emailVerified: false }).where(eq(userTable.id, user.id));
    const { response } = createCredential(options.data, `https://${gcStats}`);
    const verified = await browser.request<{ code: string }>("/passkey/verify-registration", { response, name: "Laptop" });
    expect(verified).toMatchObject({ status: 403, data: { code: "EMAIL_NOT_VERIFIED" } });
    expect(await db.select().from(passkeyTable).where(eq(passkeyTable.userId, user.id))).toEqual([]);
  });
});

describe("adding a passkey", () => {
  const password = "correct-horse-battery";

  it("needs the password of an account that has one, not only a session", async () => {
    const { user, browser } = await signedIn(gcStats);
    await db
      .insert(account)
      .values({ id: randomUUID(), userId: user.id, providerId: "credential", accountId: user.id, password: await hashPassword(password) });
    const options = () => browser.request<{ code?: string }>("/passkey/generate-register-options");

    expect(await options()).toMatchObject({ status: 403, data: { code: "REAUTHENTICATION_REQUIRED" } });
    expect(await browser.request("/account/confirm", { password: "wrong-password" })).toMatchObject({ status: 400, data: { code: "INVALID_PASSWORD" } });
    expect(await options()).toMatchObject({ status: 403 });

    expect((await browser.request("/account/confirm", { password })).status).toBe(200);
    expect((await register(browser)).verified.status).toBe(200);

    // The confirmation belongs to one session.
    const ctx = await instance.auth.$context;
    const other = await ctx.internalAdapter.createSession(user.id, false, { siteId: config.sites.find((entry) => entry.host === gcStats)!.id });
    const stolen = new Browser(gcStats);
    stolen.cookies.set(sessionCookie, encodeURIComponent(`${other.token}.${await makeSignature(other.token, secret)}`));
    expect((await stolen.request("/passkey/generate-register-options")).status).toBe(403);
  });

  it("needs a recent sign-in from an account with neither a password nor 2FA", async () => {
    const { user, browser } = await signedIn(gcStats);
    await db
      .update(sessionTable)
      .set({ createdAt: new Date(Date.now() - 11 * 60_000) })
      .where(eq(sessionTable.userId, user.id));

    expect(await browser.request("/passkey/generate-register-options")).toMatchObject({ status: 403, data: { code: "SESSION_NOT_FRESH" } });
  });
});

describe("manage passkeys", () => {
  it("lists, renames and deletes the user's passkeys", async () => {
    const { browser } = await signedIn(gcStats);
    const { credential } = await register(browser);

    const [listed] = (await browser.request<Passkey[]>("/passkey/list-user-passkeys")).data;
    expect(listed).toMatchObject({ name: "Laptop", credentialID: base64url(credential.id) });

    expect((await browser.request("/passkey/update-passkey", { id: listed!.id, name: "Phone" })).status).toBe(200);
    expect((await browser.request("/passkey/list-user-passkeys")).data).toMatchObject([{ id: listed!.id, name: "Phone" }]);

    expect((await browser.request("/passkey/delete-passkey", { id: listed!.id })).status).toBe(200);
    expect((await browser.request("/passkey/list-user-passkeys")).data).toEqual([]);
    expect((await signIn(new Browser(gcStats), credential)).status).toBe(401);
  });

  it("can't rename or delete another user's passkey", async () => {
    const owner = await signedIn(gcStats);
    await register(owner.browser);
    const [listed] = (await owner.browser.request<Passkey[]>("/passkey/list-user-passkeys")).data;
    const { browser } = await signedIn(gcStats);

    expect((await browser.request("/passkey/update-passkey", { id: listed!.id, name: "Mine" })).status).not.toBe(200);
    expect((await browser.request("/passkey/delete-passkey", { id: listed!.id })).status).not.toBe(200);
    expect((await owner.browser.request("/passkey/list-user-passkeys")).data).toMatchObject([{ id: listed!.id, name: "Laptop" }]);
  });
});
