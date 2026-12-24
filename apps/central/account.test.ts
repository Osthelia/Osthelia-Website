// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const pagesDir = join(import.meta.dirname, "src");
let loads = 0;

Object.defineProperty(navigator, "languages", { configurable: true, value: ["en"] });
afterEach(() => vi.unstubAllGlobals());

/** A central page at `search`, with its script run and the API answering `status` and `body`. */
async function open(page: string, search = "", status = 200, body: object = {}) {
  const html = readFileSync(join(pagesDir, page, "index.html"), "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
  history.replaceState(null, "", `/${page}${search}`);
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetch);
  await import(/* @vite-ignore */ `${join(pagesDir, `assets/${page}.js`)}?load=${++loads}`);
  return fetch;
}

const $ = (id: string) => document.getElementById(id) as HTMLInputElement;

async function submit(form: string, values: Record<string, string>) {
  for (const [id, value] of Object.entries(values)) $(id).value = value;
  $(form).dispatchEvent(new Event("submit", { cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve));
}

const account = { name: "Ada", username: "ada", email: "ada@example.test", password: "a long password" };

describe("registration page", () => {
  it("names each field that is missing or wrong, without sending anything", async () => {
    const fetch = await open("register", "?client_id=app");
    expect($("login-link").getAttribute("href")).toBe("/login?client_id=app");
    await submit("register-form", { name: "", username: "a b", email: "nope", password: "short" });
    expect(["name", "username", "email", "password"].map((id) => $(`${id}-error`).hidden)).toEqual([false, false, false, false]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows what the server refused on its field", async () => {
    await open("register", "", 422, { code: "USERNAME_IS_ALREADY_TAKEN" });
    await submit("register-form", account);
    expect($("username-error").textContent).toBe("This username is already taken.");
    expect($("done-step").hidden).toBe(true);
  });

  it("sends the account and asks to check the email", async () => {
    const fetch = await open("register");
    await submit("register-form", account);
    expect(fetch).toHaveBeenCalledWith("/o-id/sign-up/email", expect.objectContaining({ body: JSON.stringify(account) }));
    expect($("done-step").hidden).toBe(false);
  });
});

describe("password reset page", () => {
  it("asks for the link", async () => {
    const fetch = await open("reset-password");
    await submit("request-form", { email: account.email });
    expect(fetch).toHaveBeenCalledWith("/o-id/request-password-reset", expect.anything());
    expect($("sent-step").hidden).toBe(false);
  });

  it("sets the new password with the token of the link", async () => {
    const fetch = await open("reset-password", "?token=abc");
    await submit("choose-form", { password: account.password });
    expect(fetch).toHaveBeenCalledWith(
      "/o-id/reset-password",
      expect.objectContaining({ body: JSON.stringify({ newPassword: account.password, token: "abc" }) }),
    );
    expect($("done-step").hidden).toBe(false);
  });
});

describe("email confirmation page", () => {
  it("confirms, or explains a dead link and offers a new one", async () => {
    await open("verify-email", "?done=1");
    expect($("confirmed-step").hidden).toBe(false);
    await open("verify-email", "?done=1&error=TOKEN_EXPIRED");
    expect($("confirmed-step").hidden).toBe(true);
    expect($("link-error").hidden).toBe(false);
  });

  it("points to the new address after the old one approves a change", async () => {
    await open("verify-email", "?done=approved");
    expect($("approved-step").hidden).toBe(false);
    expect($("confirmed-step").hidden).toBe(true);
  });
});
