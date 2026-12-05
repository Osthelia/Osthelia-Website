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

  it("flags values that are too long instead of truncating them", () => {
    expect(validateContact({ ...valid, name: "a".repeat(201), message: "a".repeat(1001) })).toEqual({ name: "nameTooLong", message: "messageTooLong" });
  });

  it("rejects address delimiters in the email", () => {
    expect(validateContact({ ...valid, email: "a<b>@example.org" })).toEqual({ email: "emailInvalid" });
  });
});
