import { passkey } from "@better-auth/passkey";
import { BASE_ERROR_CODES } from "better-auth";
import { organization, twoFactor, username } from "better-auth/plugins";
import { describe, expect, it } from "vitest";
import { ErrorCode } from "./errors.ts";

describe("ErrorCode", () => {
  it("uses each name as its value", () => {
    for (const [name, value] of Object.entries(ErrorCode)) expect(value).toBe(name);
  });

  it.each([
    ["core", BASE_ERROR_CODES],
    ["two-factor", twoFactor().$ERROR_CODES],
    ["username", username().$ERROR_CODES],
    ["organization", organization().$ERROR_CODES],
    ["passkey", passkey().$ERROR_CODES],
  ])("has every Better Auth %s code", (_, codes) => {
    expect(Object.keys(codes).filter((code) => !(code in ErrorCode))).toEqual([]);
  });

  it.each(["UNKNOWN_HOST", "INVALID_ORIGIN", "NO_SESSION", "INVALID_ROLE"])("has %s", (code) => {
    expect(ErrorCode).toHaveProperty(code);
  });
});
