import { type AdminSite, centralSiteSlug } from "@osthelia/id-contract";
import { describe, expect, it } from "vitest";
import { readClient } from "./Clients.tsx";
import { readSite } from "./Sites.tsx";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

const siteValues = {
  host: " Example.test ",
  slug: "example",
  name: "Example",
  home_url: "https://example.test",
  email_from: "no-reply@example.test",
  default_locale: "en",
  locales: "en\nde",
  allowed_redirect_origins: "https://example.test",
  webhook_url: "",
  service_scopes: "profiles:read",
};

describe("readSite", () => {
  it("builds the maps from one field per option and leaves empty options out", () => {
    const body = readSite(
      form({
        ...siteValues,
        "page_urls.verifyEmail": "https://example.test/{locale}/verify",
        "page_urls.resetPassword": " https://example.test/reset ",
        "legal_links.terms": "https://example.test/terms",
        "email_branding.accentColor": "#fff",
        "email_branding.logoUrl": "",
      }),
    );

    expect(body).toMatchObject({
      host: "Example.test",
      locales: ["en", "de"],
      page_urls: { verifyEmail: "https://example.test/{locale}/verify", resetPassword: "https://example.test/reset" },
      legal_links: { terms: "https://example.test/terms" },
      email_branding: { accentColor: "#fff" },
      webhook_url: null,
      service_scopes: ["profiles:read"],
    });
    expect((body as { email_branding: object }).email_branding).not.toHaveProperty("logoUrl");
  });

  it("sends empty maps when no option is filled in", () => {
    expect(readSite(form(siteValues))).toMatchObject({ page_urls: {}, legal_links: {}, email_branding: {} });
  });

  it("keeps options of a site that this form does not know, and drops the ones that were emptied", () => {
    const existing = {
      page_urls: { login: "https://old.test/login", custom: "https://old.test/custom" },
      legal_links: {},
      email_branding: {},
    } as unknown as AdminSite;

    const body = readSite(form(siteValues), existing) as { page_urls: Record<string, string> };

    expect(body.page_urls).toEqual({ custom: "https://old.test/custom" });
  });

  it("sends the slug when editing a site, except for the central site", () => {
    const existing = { slug: "old", page_urls: {}, legal_links: {}, email_branding: {} } as unknown as AdminSite;
    expect(readSite(form(siteValues), existing)).toMatchObject({ slug: "example" });
    expect(readSite(form({ ...siteValues, slug: "" }), { ...existing, slug: centralSiteSlug })).toHaveProperty("slug", undefined);
  });

  it.each([
    ["page_urls.verifyEmail", "not a url", "Verify email page"],
    ["page_urls.login", "javascript:alert(1)", "Login page"],
    ["legal_links.privacy", "ftp://example.test/p", "Privacy policy"],
    ["email_branding.logoUrl", "logo.png", "Logo URL"],
    ["email_branding.accentColor", "purple", "Accent colour"],
    ["email_branding.textColor", "#12345", "Text colour"],
  ])("rejects %s = %s and names the option", (name, value, label) => {
    expect(readSite(form({ ...siteValues, [name]: value }))).toContain(label);
  });
});

describe("readClient", () => {
  const values = {
    client_name: "Tool",
    redirect_uris: "https://t.test/cb\nhttps://t.test/cb2",
    post_logout_redirect_uris: "",
    scope: "openid profile",
    token_endpoint_auth_method: "none",
  };

  it("sets the authentication method only when creating", () => {
    expect(readClient(form(values), true)).toEqual({
      client_name: "Tool",
      redirect_uris: ["https://t.test/cb", "https://t.test/cb2"],
      scope: "openid profile",
      skip_consent: false,
      enable_end_session: false,
      token_endpoint_auth_method: "none",
    });
    expect(readClient(form({ ...values, disabled: "on" }), false)).toMatchObject({ disabled: true });
    expect(readClient(form(values), false)).not.toHaveProperty("token_endpoint_auth_method");
  });

  it("leaves out an empty scope and empty lists", () => {
    const body = readClient(form({ ...values, scope: " " }), false);

    expect(body).not.toHaveProperty("scope");
    expect(body).not.toHaveProperty("post_logout_redirect_uris");
  });
});
