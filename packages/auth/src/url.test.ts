import { describe, expect, it } from "vitest";
import { trimTrailingSlashes } from "./url.ts";

describe("trimTrailingSlashes", () => {
  it("removes only the trailing slashes", () => {
    expect(trimTrailingSlashes("http://id:3000/a//b///")).toBe("http://id:3000/a//b");
    expect(trimTrailingSlashes("http://id:3000")).toBe("http://id:3000");
    expect(trimTrailingSlashes("///")).toBe("");
  });
});
