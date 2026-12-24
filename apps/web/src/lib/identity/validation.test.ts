import { describe, expect, it } from "vitest";
import { validateClient, validateEmail, validateGroup, validateSite, type SiteInput } from "./validation";

const site: SiteInput = {
  name: "Site",
  slug: "site",
  host: "example.com",
  homeUrl: "https://example.com",
  emailFrom: "no-reply@example.com",
  defaultLocale: "en",
  locales: "",
  redirectOrigins: "",
  webhookUrl: "",
  serviceScopes: "",
  pageUrls: {},
  legalLinks: {},
  branding: {},
};

describe("identity validation", () => {
  it("accepts a complete site", () => {
    expect(validateSite(site)).toEqual({});
  });

  it("names each wrong site value", () => {
    const wrong = { ...site, name: " ", slug: "No Spaces", homeUrl: "ftp://example.com", redirectOrigins: "nope", branding: { accentColor: "red" } };
    expect(validateSite(wrong)).toEqual({
      name: "required",
      slug: "invalidSlug",
      homeUrl: "invalidUrl",
      redirectOrigins: "invalidUrl",
      "branding.accentColor": "invalidColor",
    });
  });

  it("applies the URL rules of Osthelia ID", () => {
    const wrong = { ...site, homeUrl: "http://example.com", redirectOrigins: "https://example.com/path" };
    expect(validateSite(wrong)).toEqual({ homeUrl: "insecureUrl", redirectOrigins: "invalidOrigin" });
    expect(validateSite({ ...site, homeUrl: "http://localhost:3000" })).toEqual({});
    const client = {
      name: "Client",
      scope: "",
      authMethod: "none",
      skipConsent: false,
      endSession: false,
      disabled: false,
      internal: false,
      openToAll: false,
      allowedGroupIds: [],
    };
    expect(validateClient({ ...client, redirectUris: "not a url", postLogoutUris: "http://example.com" })).toEqual({
      redirectUris: "invalidRedirectUri",
      postLogoutUris: "insecureUrl",
    });
  });

  it("checks emails, groups and clients", () => {
    expect(validateEmail("nope")).toEqual({ email: "invalidEmail" });
    expect(validateGroup({ slug: "", description: "x".repeat(501) })).toEqual({ slug: "required", description: "tooLong" });
    expect(
      validateClient({
        name: "",
        redirectUris: "",
        postLogoutUris: "",
        scope: "",
        authMethod: "other",
        skipConsent: false,
        endSession: false,
        disabled: false,
        internal: false,
        openToAll: false,
        allowedGroupIds: [],
      }),
    ).toEqual({ name: "required", redirectUris: "required", authMethod: "invalidChoice" });
  });
});
