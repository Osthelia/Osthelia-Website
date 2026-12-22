import { NextRequest, type NextFetchEvent } from "next/server";
import { describe, expect, it, vi } from "vitest";
import proxy from "./proxy";

vi.mock("./lib/carbon/count-visits", () => ({ recordVisit: async () => {} }));

const visit = (path: string, headers = {}) =>
  proxy(new NextRequest(`https://osthelia.org${path}`, { headers }), { waitUntil: () => {} } as unknown as NextFetchEvent).headers;
const nonceOf = (policy: string | null) => policy?.match(/script-src 'nonce-([^']+)' 'strict-dynamic';/)?.[1];

describe("script policy", () => {
  it("allows only scripts with a nonce that is new for every request", () => {
    const [first, second] = [visit("/en/news"), visit("/en/news")].map((headers) => headers.get("content-security-policy"));
    expect(nonceOf(first!)).toBeTruthy();
    expect(nonceOf(first!)).not.toBe(nonceOf(second!));
    expect(first).not.toContain("unsafe-");
  });

  it("hands the page the same nonce, whatever the browser sent", () => {
    for (const path of ["/", "/team", "/en/dashboard"]) {
      const headers = visit(path, { "x-nonce": "guess", "content-security-policy": "script-src 'nonce-guess'" });
      const policy = headers.get("content-security-policy");
      expect(headers.get("x-middleware-request-content-security-policy"), path).toBe(policy);
      expect(headers.get("x-middleware-request-x-nonce"), path).toBe(nonceOf(policy));
    }
  });
});
