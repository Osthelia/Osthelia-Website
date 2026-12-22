import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { identityRequest } from "@/lib/identity/request";
import { getDashboardAccess, getDashboardWriteAccess } from "./access";

vi.mock("@/lib/identity/request", () => ({ identityRequest: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("react", () => ({ cache: <T>(fn: T) => fn }));

describe("dashboard access", () => {
  beforeEach(() => vi.mocked(identityRequest).mockReset());

  it.each([
    [{ ok: true, data: [] }, "allowed"],
    [{ ok: false, status: 401 }, "signedOut"],
    [{ ok: false, status: 403, code: "NOT_ADMIN" }, "notAdmin"],
    [{ ok: false, status: 403, code: "TWO_FACTOR_REQUIRED" }, "weak"],
    [{ ok: false, status: 503 }, "unavailable"],
    [{ ok: false, status: 404 }, "unavailable"],
  ] as const)("reads %o as %s", async (answer, access) => {
    vi.mocked(identityRequest).mockResolvedValue(answer);
    expect(await getDashboardAccess()).toBe(access);
  });

  // A layout does not run again on client navigation.
  it("is checked by every dashboard page", () => {
    const root = fileURLToPath(new URL("../../app/[locale]/(dashboard)/dashboard", import.meta.url));
    const pages = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("page.tsx"));
    expect(pages.length).toBeGreaterThan(10);
    for (const page of pages) expect(readFileSync(`${root}/${page}`, "utf8"), page).toContain("await requireDashboardAccess();");
  });
});

describe("dashboard changes", () => {
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

  it.each([
    [minutesAgo(5), "allowed"],
    [minutesAgo(61), "stale"],
    [undefined, "stale"],
  ])("answers a session opened at %s with %s", async (createdAt, access) => {
    vi.mocked(identityRequest).mockImplementation(async (path) => ({ ok: true, data: path === "/get-session" ? { session: { createdAt } } : [] }) as never);
    expect(await getDashboardWriteAccess()).toBe(access);
  });

  it("are denied without the admin access", async () => {
    vi.mocked(identityRequest).mockResolvedValue({ ok: false, status: 403, code: "NOT_ADMIN" });
    expect(await getDashboardWriteAccess()).toBe("denied");
  });
});

describe("news preview", () => {
  // Drafts are reachable by their address, so the preview needs the same access as the dashboard.
  it("only shows unpublished articles to admins", () => {
    const page = readFileSync(fileURLToPath(new URL("../../app/[locale]/(site)/news/[slug]/page.tsx", import.meta.url)), "utf8");
    expect(page).toContain("(await hasDashboardAccess()) ? await getNewsBySlug(slug) : null");
  });
});
