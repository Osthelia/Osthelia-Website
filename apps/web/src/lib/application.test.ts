import { describe, expect, it } from "vitest";
import { SPONTANEOUS, validateApplication } from "./application";

const valid = { name: "Ada", email: "ada@example.org", position: "abc", message: "Un message d'au moins vingt caractères." };

describe("validateApplication", () => {
  it("accepts an open position or a spontaneous application", () => {
    expect(validateApplication(valid, ["abc"])).toEqual({});
    expect(validateApplication({ ...valid, position: SPONTANEOUS }, [])).toEqual({});
  });

  it("rejects a position that is not open", () => {
    expect(validateApplication(valid, ["def"])).toEqual({ position: "position" });
  });

  it("flags every missing field", () => {
    expect(validateApplication({ name: "", email: "", position: "", message: "" }, [])).toEqual({
      name: "name",
      email: "emailRequired",
      position: "position",
      message: "message",
    });
  });

  it("rejects a message that is too long", () => {
    expect(validateApplication({ ...valid, message: "a".repeat(2001) }, ["abc"])).toEqual({ message: "messageTooLong" });
  });
});
