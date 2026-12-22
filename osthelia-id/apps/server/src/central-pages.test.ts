import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { loadSites } from "./auth/auth.ts";
import { centralPagesPolicy, parseLegalLinks } from "./central-pages.ts";
import type { Db } from "./db/index.ts";
import { oauthClient, site, user } from "./db/schema/index.ts";
import { createTestDatabase } from "./db/test-database.ts";

const central = "auth.osthelia.test";
const gcStats = "gc-stats.test";
const proxy = "10.0.0.5";
const pagesDir = join(import.meta.dirname, "../../central/src");
const adminDir = mkdtempSync(join(tmpdir(), "admin-app-"));

let db: Db;
let drop: () => Promise<void>;
let app: ReturnType<typeof createApp>["app"];

beforeAll(async () => {
  mkdirSync(join(adminDir, "assets"));
  writeFileSync(join(adminDir, "index.html"), "<!doctype html><title>Admin</title>");
  writeFileSync(join(adminDir, "assets/app.js"), "export {};");
  ({ db, drop } = await createTestDatabase());
  await db.insert(site).values({
    host: gcStats,
    slug: "gc-stats",
    name: "GC-Stats",
    homeUrl: `https://${gcStats}`,
    pageUrls: { login: `https://${gcStats}/login`, resetPassword: `https://${gcStats}/reset-password`, verifyEmail: `https://${gcStats}/verify-email` },
    emailFrom: `no-reply@${gcStats}`,
    defaultLocale: "en",
    allowedRedirectOrigins: [`https://${gcStats}`],
  });
  ({ app } = createApp({
    db,
    sites: await loadSites(db),
    centralUrl: new URL(`https://${central}`),
    passkeyRpId: "osthelia.test",
    secret: "test-only-secret-0123456789abcdef0123456789",
    trustedProxies: ["10.0.0.0/8"],
    sendEmail: async () => {},
    centralPagesDir: pagesDir,
    adminAppDir: adminDir,
  }));
});

afterAll(async () => {
  rmSync(adminDir, { recursive: true });
  await drop();
});

let clients = 0;
const nextClient = () => `198.18.0.${++clients}`;

function send(host: string, path: string, init: { method?: string; body?: unknown; headers?: Record<string, string>; peer?: string } = {}) {
  const { method = "GET", body, headers = {}, peer = proxy } = init;
  return app.request(
    `http://osthelia-id:3000${path}`,
    {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { "content-type": "application/json", "x-forwarded-host": host, "x-forwarded-for": nextClient(), origin: `https://${host}`, ...headers },
    },
    { incoming: { socket: { remoteAddress: peer } } } as never,
  );
}

const files = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)],
  );

describe("hosting", () => {
  it.each(["/login", "/consent", "/passkey", "/", "/assets/login.js", "/assets/style.css"])("serves %s on the central host with the policy", async (path) => {
    const response = await send(central, path);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toBe(centralPagesPolicy);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-cache");
  });

  it("serves pages as HTML and scripts as JavaScript", async () => {
    expect((await send(central, "/login")).headers.get("content-type")).toContain("text/html");
    expect((await send(central, "/assets/login.js")).headers.get("content-type")).toContain("javascript");
  });

  it("never serves them on a site host", async () => {
    for (const path of ["/login", "/consent", "/passkey", "/assets/login.js"]) {
      const response = await send(gcStats, path);
      expect(response.status, path).toBe(404);
      expect(response.headers.get("content-security-policy"), path).toBeNull();
    }
  });

  it("goes by the Host header when the request does not come from a trusted proxy", async () => {
    // A stranger can't pass a site off as the central host with a forwarded header.
    expect((await send(central, "/login", { peer: "203.0.113.9", headers: { host: gcStats } })).status).toBe(404);
    expect((await send(gcStats, "/login", { peer: "203.0.113.9", headers: { host: central } })).status).toBe(200);
  });

  it("does not put the page policy on the API", async () => {
    const response = await send(central, "/o-id/get-session");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toBeNull();
  });

  it("does not serve files outside the directory", async () => {
    expect((await send(central, "/../package.json")).status).toBe(404);
    expect((await send(central, "/%2e%2e/package.json")).status).toBe(404);
  });
});

describe("legal links", () => {
  const links = { terms: "https://osthelia.test/terms", privacy: "https://osthelia.test/privacy" };

  it("answers with none when they are not configured", async () => {
    const response = await send(central, "/legal.json");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
    expect(response.headers.get("content-security-policy")).toBe(centralPagesPolicy);
  });

  it("answers with the configured links, on the central host only", async () => {
    const { app: configured } = createApp({
      db,
      sites: await loadSites(db),
      centralUrl: new URL(`https://${central}`),
      passkeyRpId: "osthelia.test",
      secret: "test-only-secret-0123456789abcdef0123456789",
      trustedProxies: ["10.0.0.0/8"],
      sendEmail: async () => {},
      centralPagesDir: pagesDir,
      legalLinks: links,
    });
    const request = (host: string) =>
      configured.request("http://osthelia-id:3000/legal.json", { headers: { "x-forwarded-host": host, "x-forwarded-for": "192.0.2.10" } }, {
        incoming: { socket: { remoteAddress: proxy } },
      } as never);

    expect(await (await request(central)).json()).toEqual(links);
    expect((await request(gcStats)).status).toBe(404);
  });

  it("is read from two URLs that are both set or both left out", () => {
    expect(parseLegalLinks(undefined, undefined)).toBeUndefined();
    expect(parseLegalLinks("", "")).toBeUndefined();
    expect(parseLegalLinks(links.terms, links.privacy)).toEqual(links);
    expect(() => parseLegalLinks(links.terms, undefined)).toThrow("set together");
    expect(() => parseLegalLinks(undefined, links.privacy)).toThrow("set together");
  });

  it("only takes http(s) URLs", () => {
    expect(() => parseLegalLinks("javascript:alert(1)", links.privacy)).toThrow("OSTHELIA_TERMS_URL");
    expect(() => parseLegalLinks(links.terms, "not a url")).toThrow("OSTHELIA_PRIVACY_URL");
  });

  it("is on every page, hidden until the links are known", () => {
    for (const page of ["login", "consent", "passkey"]) {
      const html = readFileSync(join(pagesDir, page, "index.html"), "utf8");
      expect(html, page).toMatch(/<footer id="legal"[^>]*\shidden/);
      expect(html, page).toContain('src="/assets/legal.js"');
    }
  });
});

describe("content security policy", () => {
  it("forbids inline scripts and styles and framing", () => {
    const directives = Object.fromEntries(centralPagesPolicy.split("; ").map((directive) => directive.split(/ (.*)/s)));

    expect(directives["script-src"]).toBe("'self'");
    expect(directives["style-src"]).toBe("'self'");
    expect(directives["frame-ancestors"]).toBe("'none'");
    expect(centralPagesPolicy).not.toContain("unsafe-");
  });

  it("is met by every page: no inline script, style or event handler", () => {
    const pages = files(pagesDir).filter((file) => file.endsWith(".html"));
    expect(pages.length).toBeGreaterThanOrEqual(3);
    for (const page of pages) {
      const html = readFileSync(page, "utf8");
      const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)];
      for (const [, attributes] of scripts) expect(attributes, page).toMatch(/\bsrc="\/assets\/[\w-]+\.js"/);
      expect(html, page).not.toMatch(/<script\b[^>]*>\s*[^<\s]/i);
      expect(html, page).not.toMatch(/<style\b/i);
      expect(html, page).not.toMatch(/\sstyle\s*=/i);
      expect(html, page).not.toMatch(/\son[a-z]+\s*=/i);
      expect(html, page).not.toMatch(/javascript:/i);
      expect(html, page).not.toMatch(/(?:src|href)="https?:/i);
    }
  });

  it("loads nothing from another origin and builds no markup from strings", () => {
    for (const script of files(pagesDir).filter((file) => file.endsWith(".js"))) {
      const code = readFileSync(script, "utf8");
      expect(code, script).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
      expect(code, script).not.toMatch(/https?:\/\//);
    }
  });
});

describe("the sign-in flow of an app", () => {
  const clientId = "test-app";
  const redirectUri = "https://app.example.com/callback";
  const email = "ada@example.com";
  const password = "correct-horse-battery";

  const authorizeUrl = (scope: string, extra: Record<string, string> = {}) =>
    `/o-id/oauth2/authorize?${new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope,
      state: "abc",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
      ...extra,
    })}`;

  const cookieOf = (response: Response) =>
    response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";")[0])
      .join("; ");

  beforeAll(async () => {
    await db.insert(oauthClient).values({
      id: "client-1",
      clientId,
      name: "Test app",
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: "none",
      requirePKCE: true,
      scopes: ["openid", "profile", "email"],
      skipConsent: false,
    });
    const registered = await send(gcStats, "/o-id/sign-up/email", { method: "POST", body: { name: "Ada", email, password, username: "ada" } });
    expect(registered.status).toBe(200);
    await db.update(user).set({ emailVerified: true });
  });

  it("sends a visitor without a session to the login page, which resumes the request after sign-in", async () => {
    const authorize = await send(central, authorizeUrl("openid profile"));
    expect(authorize.status).toBe(302);
    const login = new URL(authorize.headers.get("location")!, `https://${central}`);
    expect(login.pathname).toBe("/login");
    expect((await send(central, `${login.pathname}${login.search}`)).status).toBe(200);

    const signedIn = await send(central, "/o-id/sign-in/email", { method: "POST", body: { email, password, oauth_query: login.search.slice(1) } });

    expect(signedIn.status).toBe(200);
    // The consent screen first: the client doesn't skip it.
    const next = new URL(((await signedIn.json()) as { url: string }).url, `https://${central}`);
    expect(next.pathname).toBe("/consent");
    expect(next.searchParams.get("client_id")).toBe(clientId);
    expect(next.searchParams.get("scope")).toBe("openid profile");

    const cookie = cookieOf(signedIn);
    expect((await send(central, `${next.pathname}${next.search}`, { headers: { cookie } })).status).toBe(200);
    const client = await send(central, `/o-id/oauth2/public-client?client_id=${clientId}`, { headers: { cookie } });
    expect(await client.json()).toMatchObject({ client_name: "Test app" });

    const accepted = await send(central, "/o-id/oauth2/consent", {
      method: "POST",
      headers: { cookie },
      body: { accept: true, oauth_query: next.search.slice(1) },
    });

    expect(accepted.status).toBe(200);
    const callback = new URL(((await accepted.json()) as { url: string }).url);
    expect(`${callback.origin}${callback.pathname}`).toBe(redirectUri);
    expect(callback.searchParams.get("code")).toBeTruthy();
    expect(callback.searchParams.get("state")).toBe("abc");
  });

  it("stops on the home page, which explains it, when the redirect address is not registered", async () => {
    const authorize = await send(central, authorizeUrl("openid", { redirect_uri: "https://evil.example.com/callback" }));

    expect(authorize.status).toBe(302);
    const location = new URL(authorize.headers.get("location")!, `https://${central}`);
    expect(location.origin).toBe(`https://${central}`);
    expect(location.pathname).toBe("/");
    expect(location.searchParams.get("error")).toBe("invalid_redirect");
    const home = await send(central, `${location.pathname}${location.search}`);
    expect(home.status).toBe(200);
    expect(await home.text()).toContain('src="/assets/home.js"');
  });

  it("returns a denial to the app", async () => {
    const login = new URL((await send(central, authorizeUrl("openid", { prompt: "consent" }))).headers.get("location")!, `https://${central}`);
    const signedIn = await send(central, "/o-id/sign-in/email", { method: "POST", body: { email, password, oauth_query: login.search.slice(1) } });
    const next = new URL(((await signedIn.json()) as { url: string }).url, `https://${central}`);

    const denied = await send(central, "/o-id/oauth2/consent", {
      method: "POST",
      headers: { cookie: cookieOf(signedIn) },
      body: { accept: false, oauth_query: next.search.slice(1) },
    });

    expect(new URL(((await denied.json()) as { url: string }).url).searchParams.get("error")).toBe("access_denied");
  });

  describe("with two-factor authentication", () => {
    const twoFactorEmail = "grace@example.com";
    const period = 30_000;
    const code = (key: Uint8Array, offset = 0) => createOTP(key).hotp(Math.floor(Date.now() / period) + offset);

    afterEach(() => {
      vi.useRealTimers();
    });

    it("resumes the request after the code step", async () => {
      await send(gcStats, "/o-id/sign-up/email", { method: "POST", body: { name: "Grace", email: twoFactorEmail, password, username: "grace" } });
      await db.update(user).set({ emailVerified: true });
      const first = await send(central, "/o-id/sign-in/email", { method: "POST", body: { email: twoFactorEmail, password } });
      const cookie = cookieOf(first);
      const enabled = await send(central, "/o-id/two-factor/enable", { method: "POST", headers: { cookie }, body: { password } });
      const { totpURI } = (await enabled.json()) as { totpURI: string };
      const key = base32.decode(new URL(totpURI).searchParams.get("secret")!);
      const confirmed = await send(central, "/o-id/two-factor/verify-totp", { method: "POST", headers: { cookie }, body: { code: await code(key) } });
      expect(confirmed.status).toBe(200);
      // The next code must be newer than the one that confirmed the setup.
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + period });

      const login = new URL((await send(central, authorizeUrl("openid", { prompt: "consent" }))).headers.get("location")!, `https://${central}`);
      const challenge = await send(central, "/o-id/sign-in/email", {
        method: "POST",
        body: { email: twoFactorEmail, password, oauth_query: login.search.slice(1) },
      });
      expect(await challenge.json()).toMatchObject({ twoFactorRedirect: true });

      const verified = await send(central, "/o-id/two-factor/verify-totp", {
        method: "POST",
        headers: { cookie: cookieOf(challenge) },
        body: { code: await code(key), oauth_query: login.search.slice(1) },
      });

      expect(verified.status).toBe(200);
      expect(new URL(((await verified.json()) as { url: string }).url, `https://${central}`).pathname).toBe("/consent");
    });
  });
});

describe("admin app", () => {
  it.each(["/admin", "/admin/", "/admin/assets/app.js"])("serves %s on the central host with the policy", async (path) => {
    const response = await send(central, path);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toBe(centralPagesPolicy);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-cache");
  });

  it("never serves it on a site host", async () => {
    for (const path of ["/admin", "/admin/", "/admin/assets/app.js"]) {
      const response = await send(gcStats, path);
      expect(response.status, path).toBe(404);
      expect(response.headers.get("content-security-policy"), path).toBeNull();
    }
  });

  it("does not serve other paths from its directory, nor the other way around", async () => {
    expect((await send(central, "/assets/app.js")).status).toBe(404);
    expect((await send(central, "/administrator")).status).toBe(404);
    expect((await send(central, "/admin/%2e%2e/package.json")).status).toBe(404);
  });

  it("leaves the admin API alone", async () => {
    const response = await send(central, "/o-id/admin/admins");

    expect(response.status).toBe(401);
    expect(response.headers.get("content-security-policy")).toBeNull();
  });

  it("has a page that meets the policy: one external script, no inline code", () => {
    const html = readFileSync(join(import.meta.dirname, "../../admin/src/index.html"), "utf8");

    expect([...html.matchAll(/<script\b([^>]*)>/gi)].map(([, attributes]) => attributes)).toEqual([expect.stringMatching(/\bsrc="\.\/main\.tsx"/)]);
    expect(html).not.toMatch(/<script\b[^>]*>\s*[^<\s]/i);
    expect(html).not.toMatch(/<style\b|\sstyle\s*=|\son[a-z]+\s*=|javascript:/i);
  });
});
