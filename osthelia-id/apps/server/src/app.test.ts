import { readFile } from "node:fs/promises";
import { SESSION_COOKIE } from "@osthelia/id-contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, maxBodyBytes, securityTxtExpires } from "./app.ts";
import { type AuthConfig, loadSites } from "./auth/auth.ts";
import type { Db } from "./db/index.ts";
import { site } from "./db/schema/index.ts";
import { createTestDatabase } from "./db/test-database.ts";
import { proxyList } from "./host.ts";

const gcStats = "gc-stats.test";
const osthelia = "osthelia.test";
const central = "auth.osthelia.test";
const proxy = "10.0.0.5";
const stranger = "203.0.113.9";
const client = "192.0.2.10";

const testSite = (host: string, slug: string) => ({
  host,
  slug,
  name: slug,
  homeUrl: `https://${host}`,
  emailFrom: `no-reply@${host}`,
  defaultLocale: "en",
  allowedRedirectOrigins: [`https://${host}`, `https://preview.${host}`],
});

let db: Db;
let drop: () => Promise<void>;

const config = async (): Promise<AuthConfig> => ({
  db,
  sites: await loadSites(db),
  centralUrl: new URL(`https://${central}`),
  passkeyRpId: "osthelia.test",
  secret: "test-only-secret-0123456789abcdef0123456789",
  trustedProxies: ["10.0.0.0/8"],
  sendEmail: async () => {},
});
const createInstance = async () => createApp(await config()).app;
type App = Awaited<ReturnType<typeof createInstance>>;

let app: App;

beforeAll(async () => {
  ({ db, drop } = await createTestDatabase());
  await db.insert(site).values([testSite(gcStats, "gc-stats"), testSite(osthelia, "osthelia")]);
  app = await createInstance();
});

afterAll(() => drop());

const fromPeer = (address: string) => ({ incoming: { socket: { remoteAddress: address } } }) as never;

/** A request as it reaches the server: from `client` through a site's rewrite (a trusted proxy) unless `peer` says otherwise. */
function send(
  target: App,
  host: string,
  path: string,
  { peer = proxy, headers = {}, ...init }: Omit<RequestInit, "headers"> & { peer?: string; headers?: Record<string, string> } = {},
) {
  return target.request(
    `http://osthelia-id:3000${path}`,
    { ...init, headers: { "x-forwarded-host": host, "x-forwarded-for": client, ...headers } },
    fromPeer(peer),
  );
}

const post = (host: string, path: string, body: unknown, headers: Record<string, string> = {}) =>
  send(app, host, path, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });

describe("request size", () => {
  const padded = (bytes: number) => JSON.stringify({ email: "someone@example.test", password: "wrong-password", padding: "x".repeat(bytes) });
  const signIn = (body: string | ReadableStream, headers = {}) =>
    send(app, central, "/o-id/sign-in/email", {
      method: "POST",
      body,
      headers: { "content-type": "application/json", ...headers },
      duplex: "half",
    } as RequestInit & {
      headers: Record<string, string>;
    });

  it("refuses a body over the limit, with or without a declared length", async () => {
    const body = padded(maxBodyBytes);
    expect((await signIn(body, { "content-length": String(body.length) })).status).toBe(413);
    expect((await signIn(new Blob([body]).stream())).status).toBe(413);
  });

  it("reads a body just below the limit", async () => {
    expect((await signIn(padded(maxBodyBytes - 1024))).status).toBe(401);
  });

  it("holds on the private routes too", async () => {
    const { internal } = createApp(await config());
    const response = await internal.request("/internal/profiles", { method: "POST", body: padded(maxBodyBytes) });
    expect(response.status).toBe(413);
  });
});

describe("hosts", () => {
  it("serves every site from the site table and the central host", async () => {
    for (const host of [gcStats, osthelia, central]) {
      expect((await send(app, host, "/o-id/get-session")).status, host).toBe(200);
    }
  });

  it("rejects an unknown host", async () => {
    const response = await send(app, "evil.test", "/o-id/get-session");

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "UNKNOWN_HOST" });
  });

  it("rejects an unknown host on POST too", async () => {
    expect((await post("evil.test", "/o-id/sign-out", {})).status).toBe(400);
  });

  it("ignores forwarded headers from anyone but a trusted proxy", async () => {
    const response = await send(app, gcStats, "/o-id/get-session", { peer: stranger });

    // The Host header (osthelia-id:3000) decides, and that is no site.
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "UNKNOWN_HOST" });
  });

  it("serves a direct request with a site's Host header", async () => {
    expect((await app.request(`https://${gcStats}/o-id/get-session`, {}, fromPeer(stranger))).status).toBe(200);
  });

  it("leaves paths outside /o-id alone", async () => {
    expect((await app.request("/does-not-exist")).status).toBe(404);
  });
});

describe("origins", () => {
  it("rejects a POST with another site's origin", async () => {
    const response = await post(gcStats, "/o-id/sign-out", {}, { origin: `https://${osthelia}` });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "INVALID_ORIGIN" });
  });

  it("rejects a POST with another site's referer, an origin of null or the wrong protocol", async () => {
    expect((await post(gcStats, "/o-id/sign-out", {}, { referer: `https://${osthelia}/login` })).status).toBe(403);
    expect((await post(gcStats, "/o-id/sign-out", {}, { origin: "null" })).status).toBe(403);
    expect((await post(gcStats, "/o-id/sign-out", {}, { origin: `http://${gcStats}` })).status).toBe(403);
  });

  it("accepts a POST from the site's own origin", async () => {
    const response = await post(gcStats, "/o-id/sign-out", {}, { origin: `https://${gcStats}`, referer: `https://${gcStats}/account` });

    expect(response.status).toBe(200);
  });

  it("accepts callback URLs from the requesting site's redirect origins only", async () => {
    const signIn = async (callbackURL: string) =>
      (await post(gcStats, "/o-id/sign-in/social", { provider: "discord", callbackURL }, { origin: `https://${gcStats}` })).json();

    // No social login is configured yet, so passing the callback check ends there.
    expect(await signIn(`https://preview.${gcStats}/home`)).toMatchObject({ code: "PROVIDER_NOT_FOUND" });
    expect(await signIn(`https://preview.${osthelia}/home`)).toMatchObject({ code: "INVALID_CALLBACK_URL" });
    expect(await signIn("https://evil.test/home")).toMatchObject({ code: "INVALID_CALLBACK_URL" });
  });
});

describe("cookies", () => {
  const attributes = (cookie: string) =>
    cookie
      .split(";")
      .slice(1)
      .map((attribute) => attribute.trim().toLowerCase());

  it("are host-only __Host- cookies: Secure, HttpOnly, SameSite=Lax, Path=/ and no Domain", async () => {
    const cookies = (await send(app, gcStats, "/o-id/passkey/generate-authenticate-options")).headers.getSetCookie();

    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatch(/^__Host-osthelia\./);
    expect(attributes(cookies[0]!)).toEqual(expect.arrayContaining(["path=/", "secure", "httponly", "samesite=lax"]));
    expect(attributes(cookies[0]!).some((attribute) => attribute.startsWith("domain="))).toBe(false);
  });

  it("include the session cookie, with the same attributes", async () => {
    const { auth } = createApp(await config());
    const { sessionToken } = (await auth.$context).authCookies;

    expect(sessionToken.name).toBe(SESSION_COOKIE);
    expect(sessionToken.attributes).toMatchObject({ secure: true, httpOnly: true, sameSite: "lax", path: "/" });
    expect(sessionToken.attributes.domain).toBeUndefined();
  });
});

describe("rate limits", () => {
  // Sign-in allows 3 requests per 10 seconds and client.
  const signIn = (target: App, forwardedFor?: string, peer = proxy) =>
    target.request(
      `https://${gcStats}/o-id/sign-in/social`,
      {
        method: "POST",
        body: JSON.stringify({ provider: "discord" }),
        headers: { "content-type": "application/json", origin: `https://${gcStats}`, ...(forwardedFor && { "x-forwarded-for": forwardedFor }) },
      },
      fromPeer(peer),
    );

  it("are shared by two server instances through the database", async () => {
    const other = await createInstance();
    const client = "198.51.100.1, 10.0.0.7";

    const statuses = [];
    for (const target of [app, other, app]) statuses.push((await signIn(target, client)).status);
    const limited = await signIn(other, client);

    expect(statuses).not.toContain(429);
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({ code: "RATE_LIMITED" });
    expect(limited.headers.get("x-retry-after")).toMatch(/^\d+$/);
  });

  it("count each client behind the proxies separately", async () => {
    for (let i = 0; i < 3; i++) await signIn(app, "198.51.100.2, 10.0.0.7");

    expect((await signIn(app, "198.51.100.3, 10.0.0.7")).status).not.toBe(429);
  });

  it("can't be dodged with a made-up X-Forwarded-For from outside the proxies", async () => {
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await signIn(app, `198.51.100.${10 + i}`, "203.0.113.50")).status);

    expect(statuses).toEqual([404, 404, 404, 429]);
  });

  it("count a client inside the cluster by its own address, not in one bucket with every other", async () => {
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await signIn(app, "10.0.1.8, 10.0.0.7")).status);

    expect(statuses).toEqual([404, 404, 404, 429]);
    expect((await signIn(app, "10.0.1.9, 10.0.0.7")).status).toBe(404);
  });

  it("count a trusted address that forwards nothing as a client of its own", async () => {
    for (let i = 0; i < 3; i++) await signIn(app, undefined, "10.0.2.1");

    expect((await signIn(app, undefined, "10.0.2.1")).status).toBe(429);
    expect((await signIn(app, undefined, "10.0.2.2")).status).toBe(404);
  });
});

describe("forwarded client address", () => {
  const forwarded = (headers: Record<string, string>) =>
    app.request("http://osthelia-id:3000/o-id/get-session", { headers: { "x-forwarded-host": gcStats, ...headers } }, fromPeer(proxy));

  it("is required from a trusted proxy that forwards a request", async () => {
    for (const headers of [{}, { "x-forwarded-for": "" }, { "x-forwarded-for": "unknown" }, { "x-forwarded-for": "unknown, 10.0.0.7" }] as Record<
      string,
      string
    >[]) {
      const response = await forwarded(headers);

      expect(response.status, JSON.stringify(headers)).toBe(400);
      expect(await response.json()).toMatchObject({ code: "MISSING_CLIENT_ADDRESS" });
    }
  });

  it("is the last address before the trusted proxies", async () => {
    expect((await forwarded({ "x-forwarded-for": "unknown, 198.51.100.40, 10.0.0.7" })).status).toBe(200);
  });
});

describe("content type sniffing", () => {
  it("is turned off for every answer of the public app", async () => {
    const responses = {
      session: await send(app, gcStats, "/o-id/get-session"),
      unknownHost: await send(app, "evil.test", "/o-id/get-session"),
      missingClient: await app.request(`https://${gcStats}/o-id/get-session`, { headers: { "x-forwarded-host": gcStats } }, fromPeer(proxy)),
      notFound: await send(app, gcStats, "/does-not-exist"),
      blocked: await post(gcStats, "/o-id/organization/create", {}),
      discovery: await send(app, central, "/.well-known/openid-configuration"),
      error: await send(app, gcStats, "/o-id/error?error=state_mismatch"),
      health: await send(app, central, "/health"),
    };

    for (const [name, response] of Object.entries(responses)) expect(response.headers.get("x-content-type-options"), name).toBe("nosniff");
  });
});

describe("errors", () => {
  it("land on the site's own page instead of Better Auth's HTML error page", async () => {
    const response = await send(app, gcStats, "/o-id/error?error=state_mismatch&error_description=<b>x</b>");

    expect(response.status).toBe(302);
    expect(response.headers.get("content-type") ?? "").not.toContain("html");
    const location = new URL(response.headers.get("location")!, `https://${gcStats}/o-id/error`);
    expect(location.origin).toBe(`https://${gcStats}`);
    expect(location.pathname).toBe("/");
    expect(location.searchParams.get("error")).toBe("state_mismatch");
  });
});

describe("network policy", () => {
  it("lets no one reach a port without saying who", async () => {
    const policy = await readFile(new URL("../k8s/network-policy.yaml", import.meta.url), "utf8");
    const rules = policy
      .split(/^ {2}ingress:$/m)[1]!
      .split(/^ {4}- /m)
      .slice(1);

    expect(rules.map((rule) => rule.match(/port: (\d+)/)?.[1])).toEqual(["3000", "3003"]);
    for (const rule of rules) expect(rule).toMatch(/^from:/);
  });
});

describe("trusted proxy list", () => {
  it("takes addresses and CIDR ranges, IPv4 and IPv6", () => {
    expect(() => proxyList(["10.0.0.0/8", "::1", "fd00::/8", "192.0.2.1"])).not.toThrow();
  });

  it("refuses anything else", () => {
    for (const entry of ["10.0.0.0/", "10.0.0.0/33", "::/129", "localhost", "10.0.0.0/8/1", "10.0.0.0/x"]) {
      expect(() => proxyList([entry]), entry).toThrow();
    }
  });
});

describe("security.txt", () => {
  it("names the disclosure contact on the central host only", async () => {
    const response = await send(app, central, "/.well-known/security.txt");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(await response.text()).toBe(
      [
        "Contact: mailto:contact@gc-stats.app",
        `Expires: ${securityTxtExpires}`,
        "Preferred-Languages: en",
        `Canonical: https://${central}/.well-known/security.txt`,
        "",
      ].join("\n"),
    );
    for (const host of [gcStats, osthelia]) expect((await send(app, host, "/.well-known/security.txt")).status, host).toBe(404);
  });

  it("has not expired", () => {
    // Fails once the date passes: then it needs a new one, about a year ahead.
    expect(new Date(securityTxtExpires).getTime()).toBeGreaterThan(Date.now());
  });
});
