import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { headers, pages, pagesPolicy } from "../../osthelia-id.mjs";
import { config } from "../proxy";
import { forwardToOstheliaId, isOstheliaIdPath } from "./osthelia-id";

vi.mock("next-intl/middleware", () => ({ default: () => () => undefined }));
vi.mock("./carbon/count-visits", () => ({ recordVisit: async () => {} }));

const forward = (path: string) => forwardToOstheliaId(new NextRequest(`https://osthelia.org${path}`));

afterEach(() => vi.unstubAllEnvs());

describe("static pages", () => {
  it("allow only their own scripts and styles, and no framing", () => {
    expect(pagesPolicy).toContain("default-src 'none'; script-src 'self'; style-src 'self'");
    expect(pagesPolicy).toContain("frame-ancestors 'none'");
    expect(pagesPolicy).not.toContain("unsafe-");
    for (const { headers: list } of headers) expect(list).toContainEqual({ key: "Content-Security-Policy", value: pagesPolicy });
  });

  it("stay out of the locale routing, unlike pages that only start with the same word", () => {
    const locales = new RegExp(`^${config.matcher[0]}$`);
    for (const page of pages) {
      expect(locales.test(`/${page}`), page).toBe(false);
      expect(locales.test(`/${page}/`), page).toBe(false);
      expect(locales.test(`/${page}istration`), page).toBe(true);
    }
    expect(locales.test("/en/news")).toBe(true);
  });
});

describe("forwarding", () => {
  it("covers the API and the addresses at the root of the issuer, nothing else", () => {
    for (const path of ["/o-id/get-session", "/.well-known/openid-configuration", "/.well-known/oauth-authorization-server", "/.well-known/security.txt"]) {
      expect(isOstheliaIdPath(path), path).toBe(true);
    }
    for (const path of ["/", "/o-idea", "/internal/session", "/metrics", "/en/o-id/get-session"]) expect(isOstheliaIdPath(path), path).toBe(false);
  });

  it("does not reach the private routes next to /o-id", () => {
    for (const path of ["/o-id/../internal/session", "/o-id/%2e%2e/internal/session"]) {
      expect(isOstheliaIdPath(new NextRequest(`https://osthelia.org${path}`).nextUrl.pathname), path).toBe(false);
    }
  });

  it("keeps the path and the query, and the host of the server", () => {
    vi.stubEnv("OSTHELIA_ID_INTERNAL_URL", "http://osthelia-id:3003");
    const target = (path: string) => forward(path).headers.get("x-middleware-rewrite");

    expect(target("/o-id/oauth2/authorize?state=a%26b")).toBe("http://osthelia-id:3003/o-id/oauth2/authorize?state=a%26b");
    expect(new URL(target("/o-id//evil.example/x")!).host).toBe("osthelia-id:3003");
  });

  it("answers 503 without an address", () => {
    vi.stubEnv("OSTHELIA_ID_INTERNAL_URL", "");
    expect(forward("/o-id/get-session").status).toBe(503);
  });
});
