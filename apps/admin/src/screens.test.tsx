// @vitest-environment jsdom
import type { AdminSite, AdminUser, Group, OstheliaAdmin } from "@osthelia/id-contract";
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Accounts } from "./Accounts.tsx";
import { Admins } from "./Admins.tsx";
import { App } from "./App.tsx";
import { Groups } from "./Groups.tsx";
import { Sites } from "./Sites.tsx";

type Handler = (body: unknown, url: URL) => Response | undefined;
let routes: Record<string, Handler>;
let requests: { path: string; body: unknown }[];
let root: HTMLElement;

const user = (overrides: Partial<AdminUser> = {}): AdminUser => ({
  id: "u1",
  email: "ada@example.test",
  email_verified: true,
  name: "Ada",
  username: "ada",
  two_factor_enabled: true,
  osthelia_admin: false,
  created_at: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

beforeEach(() => {
  routes = {};
  requests = [];
  root = document.createElement("div");
  document.body.append(root);
  vi.stubGlobal("fetch", async (url: string, init: { body?: string }) => {
    const requestUrl = new URL(url, "https://auth.test");
    const path = requestUrl.pathname.replace(/^\/o-id/, "");
    const body = init.body ? JSON.parse(init.body) : undefined;
    requests.push({ path, body });
    return routes[path]?.(body, requestUrl) ?? Response.json({ success: true });
  });
});

afterEach(() => {
  render(null, root);
  root.remove();
  vi.unstubAllGlobals();
});

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));
const mount = async (node: preact.VNode) => {
  await act(() => render(node, root));
  await settle();
};
const button = (name: string) =>
  [...root.querySelectorAll("button")].find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent?.trim()) === name)!;
const rowNames = () => [...root.querySelectorAll('tbody th[scope="row"]')].map((cell) => cell.textContent);
const click = async (name: string) => {
  await act(() => button(name).click());
  await settle();
};
const submit = async (selector: string, values: Record<string, string>) => {
  const form = root.querySelector<HTMLFormElement>(selector)!;
  for (const [name, value] of Object.entries(values)) form.querySelector<HTMLInputElement>(`[name=${name}]`)!.value = value;
  await act(() => form.requestSubmit());
  await settle();
};

describe("access", () => {
  it.each([
    ["NOT_ADMIN", "not an Osthelia admin"],
    ["TWO_FACTOR_REQUIRED", "two-factor authentication or a passkey"],
  ])("explains %s and links to the login page", async (code, message) => {
    routes["/admin/admins"] = () => Response.json({ code, message: "x" }, { status: 403 });

    await mount(<App />);

    expect(root.textContent).toContain(message);
    expect(root.querySelector("a")!.getAttribute("href")).toBe("/login#admin");
    expect(root.querySelector("nav")).toBeNull();
    expect(requests.map((request) => request.path)).toEqual(["/admin/admins"]);
  });

  it("sends a signed-out visitor to the login page, which comes back here", async () => {
    routes["/admin/admins"] = () => Response.json({ code: "UNAUTHORIZED", message: "x" }, { status: 401 });
    const replace = vi.fn();
    vi.stubGlobal("location", { hash: "", replace });

    await mount(<App />);

    expect(replace).toHaveBeenCalledExactlyOnceWith("/login#admin");
    expect(root.querySelector("nav")).toBeNull();
  });

  it("shows every screen to an admin", async () => {
    routes["/admin/admins"] = () => Response.json([]);
    routes["/admin/users"] = () => Response.json([]);

    await mount(<App />);

    expect([...root.querySelectorAll("nav a")].map((link) => link.textContent)).toEqual(["Accounts", "Admins", "Groups", "Sites", "OAuth clients", "Activity"]);
  });
});

describe("accounts", () => {
  it("keeps the selected sort when searching and shows both 2FA states as labelled icons", async () => {
    const accounts = [user({ id: "zoe", name: "Zoe", two_factor_enabled: false }), user({ id: "ada", name: "Ada" }), user({ id: "bea", name: "Bea" })];
    routes["/admin/users"] = (_, url) => Response.json(accounts.filter((account) => account.name.toLowerCase().includes(url.searchParams.get("query") ?? "")));

    await mount(<Accounts />);
    expect(rowNames()).toEqual(["Zoe", "Ada", "Bea"]);
    expect([...root.querySelectorAll('[role="img"]')].map((icon) => icon.getAttribute("title"))).toEqual(["2FA disabled", "2FA enabled", "2FA enabled"]);
    expect(button("Delete").title).toBe("Delete");

    await click("Name");
    expect(rowNames()).toEqual(["Ada", "Bea", "Zoe"]);
    expect(root.querySelector("[aria-sort]")?.getAttribute("aria-sort")).toBe("ascending");

    await click("Name");
    expect(rowNames()).toEqual(["Zoe", "Bea", "Ada"]);
    expect(root.querySelector("[aria-sort]")?.getAttribute("aria-sort")).toBe("descending");

    await submit("form", { query: "a" });
    expect(rowNames()).toEqual(["Bea", "Ada"]);
  });

  it("searches, then asks twice before deleting an account", async () => {
    routes["/admin/users"] = () => Response.json([user()]);

    await mount(<Accounts />);
    await submit("form", { query: "ada" });
    expect(requests.at(-1)).toEqual({ path: "/admin/users", body: undefined });
    expect(root.textContent).toContain("ada@example.test");

    await click("Delete");
    expect(requests.some((request) => request.path === "/admin/users/delete")).toBe(false);
    await click("Confirm: delete");

    expect(requests).toContainEqual({ path: "/admin/users/delete", body: { user_id: "u1" } });
    expect(root.textContent).toContain("The account was deleted.");
  });

  it("changes an email and shows the server's error", async () => {
    routes["/admin/users"] = () => Response.json([user()]);
    routes["/admin/users/change-email"] = () => Response.json({ code: "USER_ALREADY_EXISTS", message: "Another account uses this email" }, { status: 422 });

    await mount(<Accounts />);
    await click("Change email");
    await submit("tbody form", { email: "new@example.test" });

    expect(requests).toContainEqual({ path: "/admin/users/change-email", body: { user_id: "u1", email: "new@example.test" } });
    expect(root.textContent).toContain("Another account uses this email");
  });

  it("resets 2FA and revokes sessions after confirmation", async () => {
    routes["/admin/users"] = () => Response.json([user()]);

    await mount(<Accounts />);
    await click("Reset 2FA");
    await click("Confirm: reset 2fa");
    await click("Revoke sessions");
    await click("Confirm: revoke sessions");

    expect(requests.map((request) => request.path)).toEqual(expect.arrayContaining(["/admin/users/reset-two-factor", "/admin/users/revoke-sessions"]));
  });
});

describe("admins", () => {
  it("adds and removes an admin", async () => {
    const admin: OstheliaAdmin = { user_id: "u2", email: "b@example.test", name: "Bo", added_by: null, added_at: "2026-01-01T00:00:00.000Z" };
    routes["/admin/admins"] = () => Response.json([admin, { ...admin, name: "Ada", user_id: "u3", added_at: "2026-02-01T00:00:00.000Z" }]);

    await mount(<Admins />);
    await submit("form", { user_id: "u3" });
    await click("Added");
    expect(rowNames()).toEqual(["Bo", "Ada"]);
    await click("Added");
    expect(rowNames()).toEqual(["Ada", "Bo"]);
    await click("Added");
    await click("Remove");
    await click("Confirm: remove");

    expect(requests).toContainEqual({ path: "/admin/admins/add", body: { user_id: "u3" } });
    expect(requests).toContainEqual({ path: "/admin/admins/remove", body: { user_id: "u2" } });
  });
});

describe("groups", () => {
  it("creates a group and manages its members", async () => {
    const group: Group = { id: "g1", slug: "grafana", description: null, member_count: 1 };
    routes["/admin/groups"] = () => Response.json([group]);
    routes["/admin/groups/members"] = () => Response.json([{ user_id: "u1", added_by: null, added_at: "2026-01-01T00:00:00.000Z" }]);

    await mount(<Groups />);
    await submit("form", { slug: "argocd", description: "" });
    expect(requests).toContainEqual({ path: "/admin/groups/create", body: { slug: "argocd", description: null } });

    await click("Members");
    expect(root.textContent).toContain("u1");
    await submit(".nested form", { user_id: "u9" });
    await click("Remove");
    await click("Confirm: remove");

    expect(requests).toContainEqual({ path: "/admin/groups/add-member", body: { group_id: "g1", user_id: "u9" } });
    expect(requests).toContainEqual({ path: "/admin/groups/remove-member", body: { group_id: "g1", user_id: "u1" } });
  });
});

describe("sites", () => {
  const site: AdminSite = {
    id: "s1",
    host: "gc-stats.test",
    slug: "gc-stats",
    name: "GC-Stats",
    home_url: "https://gc-stats.test",
    page_urls: { verifyEmail: "https://gc-stats.test/verify", extra: "https://gc-stats.test/extra" },
    email_branding: { accentColor: "#112233" },
    locales: ["en"],
    default_locale: "en",
    legal_links: { terms: "https://gc-stats.test/terms" },
    allowed_redirect_origins: ["https://gc-stats.test"],
    webhook_url: null,
    service_scopes: [],
    email_from: "no-reply@gc-stats.test",
    has_webhook_secret: false,
    has_service_key: true,
  };
  const input = (name: string) => root.querySelector<HTMLInputElement>(`[name="${name}"]`)!;

  it("shows one labelled field per option in three sections, filled from the site", async () => {
    routes["/admin/sites"] = () => Response.json([site]);

    await mount(<Sites />);
    await click("Edit");

    expect([...root.querySelectorAll("legend")].map((legend) => legend.textContent)).toEqual(["Page URLs", "Legal links", "Email branding"]);
    for (const name of ["verifyEmail", "resetPassword", "organizationInvitation", "login"]) expect(input(`page_urls.${name}`)).not.toBeNull();
    for (const name of ["terms", "privacy"]) expect(input(`legal_links.${name}`)).not.toBeNull();
    for (const name of ["logoUrl", "accentColor", "backgroundColor", "textColor"]) expect(input(`email_branding.${name}`)).not.toBeNull();
    expect(input("page_urls.verifyEmail").value).toBe("https://gc-stats.test/verify");
    expect(input("email_branding.accentColor").value).toBe("#112233");
    expect(root.querySelector("textarea[name=page_urls]")).toBeNull();
    expect(root.textContent).toContain("Verify email page");
  });

  it("saves the edited options and keeps the ones it does not show", async () => {
    routes["/admin/sites"] = () => Response.json([site]);

    await mount(<Sites />);
    await click("Edit");
    input("page_urls.resetPassword").value = "https://gc-stats.test/{locale}/reset";
    input("email_branding.accentColor").value = "";
    await act(() => root.querySelector<HTMLFormElement>("li form")!.requestSubmit());
    await settle();

    const update = requests.find((request) => request.path === "/admin/sites/update")!.body as { id: string; update: Record<string, Record<string, string>> };
    expect(update.id).toBe("s1");
    expect(update.update.page_urls).toEqual({
      extra: "https://gc-stats.test/extra",
      verifyEmail: "https://gc-stats.test/verify",
      resetPassword: "https://gc-stats.test/{locale}/reset",
    });
    expect(update.update.legal_links).toEqual({ terms: "https://gc-stats.test/terms" });
    expect(update.update.email_branding).toEqual({});
  });

  it("does not send an invalid URL or colour and says which option is wrong", async () => {
    routes["/admin/sites"] = () => Response.json([site]);

    await mount(<Sites />);
    await click("Edit");
    input("legal_links.privacy").value = "not a url";
    await act(() => root.querySelector<HTMLFormElement>("li form")!.requestSubmit());
    await settle();

    expect(root.querySelector("[role=alert]")!.textContent).toContain("Privacy policy");
    expect(requests.some((request) => request.path === "/admin/sites/update")).toBe(false);
  });

  it("creates a site from the same fields", async () => {
    routes["/admin/sites"] = () => Response.json([]);

    await mount(<Sites />);
    await click("New site");
    const values: Record<string, string> = {
      name: "New",
      slug: "new",
      host: "new.test",
      home_url: "https://new.test",
      email_from: "no-reply@new.test",
      "legal_links.terms": "https://new.test/terms",
    };
    for (const [name, value] of Object.entries(values)) input(name).value = value;
    await act(() => root.querySelector<HTMLFormElement>("form.stack")!.requestSubmit());
    await settle();

    expect(requests.find((request) => request.path === "/admin/sites/create")!.body).toMatchObject({
      slug: "new",
      page_urls: {},
      legal_links: { terms: "https://new.test/terms" },
      email_branding: {},
    });
  });
});

describe("stale sign-in", () => {
  it("tells the admin to sign in again instead of treating them as signed out, and does not retry", async () => {
    routes["/admin/users"] = () => Response.json([user()]);
    routes["/admin/users/revoke-sessions"] = () => Response.json({ code: "SESSION_NOT_FRESH", message: "Sign in again" }, { status: 403 });

    await mount(<Accounts />);
    await click("Revoke sessions");
    await click("Confirm: revoke sessions");

    expect(root.textContent).toContain("Sign in again to make changes");
    expect(root.querySelector("[role=alert] a")!.getAttribute("href")).toBe("/login#admin");
    expect(root.textContent).toContain("Ada");
    expect(requests.filter((request) => request.path === "/admin/users/revoke-sessions")).toHaveLength(1);
  });

  it("shows it in a form too", async () => {
    routes["/admin/sites"] = () => Response.json([]);
    routes["/admin/sites/create"] = () => Response.json({ code: "SESSION_NOT_FRESH", message: "x" }, { status: 403 });

    await mount(<Sites />);
    await click("New site");
    for (const [name, value] of Object.entries({ name: "N", slug: "n", host: "n.test", home_url: "https://n.test", email_from: "a@n.test" }))
      root.querySelector<HTMLInputElement>(`[name="${name}"]`)!.value = value;
    await act(() => root.querySelector<HTMLFormElement>("form.stack")!.requestSubmit());
    await settle();

    expect(root.textContent).toContain("Sign in again to make changes");
  });
});
