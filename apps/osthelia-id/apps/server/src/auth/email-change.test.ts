import { describe, expect, it } from "vitest";
import { emailChangeOf } from "./email-change.ts";

const token = (payload: unknown) => `header.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.signature`;

describe("emailChangeOf", () => {
  it("reads both addresses of an email change token", () => {
    expect(emailChangeOf(token({ email: "old@example.com", updateTo: "new@example.com", requestType: "change-email-verification" }))).toEqual({
      from: "old@example.com",
      to: "new@example.com",
    });
  });

  it("finds nothing in a plain confirmation token or anything else", () => {
    for (const value of [token({ email: "old@example.com" }), token(null), token("text"), "not-a-token", "a.%%%.b", undefined, 42]) {
      expect(emailChangeOf(value), String(value)).toBeUndefined();
    }
  });
});
