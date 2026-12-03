import { describe, expect, it } from "vitest";
import { validateContact } from "./contact";

const valid = { name: "Ada", email: "ada@example.org", subject: "projects", message: "Un message d'au moins vingt caractères." };

describe("validateContact", () => {
  it("accepts a complete message", () => {
    expect(validateContact(valid)).toEqual({});
  });

  it("flags every missing field", () => {
    expect(validateContact({ name: " ", email: "", subject: "", message: "court" })).toEqual({
      name: "name",
      email: "emailRequired",
      subject: "subject",
      message: "message",
    });
  });

  it("rejects a malformed address and an unknown subject", () => {
    expect(validateContact({ ...valid, email: "ada@example", subject: "spam" })).toEqual({ email: "emailInvalid", subject: "subject" });
  });
});
