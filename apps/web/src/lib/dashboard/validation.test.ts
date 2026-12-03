import { describe, expect, it } from "vitest";
import { parseAmountToCents, slugify, validateFinanceEntry, validateSponsor } from "./validation";

describe("parseAmountToCents", () => {
  it("accepts comma and dot decimals", () => {
    expect(parseAmountToCents("12,50")).toBe(1250);
    expect(parseAmountToCents("12.5")).toBe(1250);
    expect(parseAmountToCents("8")).toBe(800);
  });

  it("rejects zero, negatives, extra decimals and text", () => {
    for (const text of ["0", "-5", "1.234", "abc", ""]) expect(parseAmountToCents(text)).toBeNull();
  });
});

describe("slugify", () => {
  it("strips accents and symbols", () => {
    expect(slugify("  mïrä & Co ")).toBe("mira-co");
    expect(slugify("???")).toBe("");
  });
});

describe("validateFinanceEntry", () => {
  const valid = { date: "2026-11-27", type: "expense", category: "software", label: "Domain", amount: "54" };

  it("returns the normalised value", () => {
    expect(validateFinanceEntry(valid)).toMatchObject({ ok: true, value: { amountCents: 5400, description: null, sourceUrl: null } });
  });

  it("reports one precise error per field", () => {
    const result = validateFinanceEntry({ date: "2026-02-30", type: "other", category: "", label: " ", amount: "x", sourceUrl: "ftp://a" });
    expect(result).toEqual({
      ok: false,
      errors: { date: "invalidDate", type: "invalidChoice", category: "required", label: "required", amount: "invalidAmount", sourceUrl: "invalidUrl" },
    });
  });
});

describe("validateSponsor", () => {
  it("requires a name, a valid link and a description", () => {
    expect(validateSponsor({ name: "", href: "x", description: "" })).toEqual({
      ok: false,
      errors: { name: "required", href: "invalidUrl", description: "required" },
    });
  });
});
