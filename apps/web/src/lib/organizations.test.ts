import { describe, expect, it } from "vitest";
import { toOrganizationInput, validateEmail, validateName, validateOrganization } from "./organizations";

const stored = toOrganizationInput({ name: "Team", logo: "http://old.test/a.png", logo_light: null, socials: [{ platform: "x", handle: "team" }] });

describe("organization forms", () => {
  it("fills the form from the organization", () => {
    expect(stored).toMatchObject({ name: "Team", logoLight: "", socials: { twitter: "team" } });
  });

  it("requires a name and https logo links, but leaves stored values alone", () => {
    expect(validateOrganization(stored, stored).errors).toEqual({});
    expect(validateOrganization({ ...stored, name: " ", logoLight: "http://new.test/b.png" }, stored).errors).toEqual({
      name: "required",
      logoLight: "invalidLink",
    });
  });

  it("checks role names and emails", () => {
    expect(validateName("a".repeat(65), 64)).toBe("tooLong");
    expect(validateEmail("nope")).toBe("invalidEmail");
    expect(validateEmail("a@b.test")).toBeUndefined();
  });
});
