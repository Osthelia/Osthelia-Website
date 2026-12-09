import { describe, expect, it } from "vitest";
import {
  EMPTY_POSITION,
  parseAmountToCents,
  slugify,
  validateFinanceEntry,
  validateNews,
  validateParty,
  validatePosition,
  validateSponsor,
} from "./validation";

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
  const valid = {
    date: "2026-11-27",
    type: "expense",
    category: "software",
    label: "Domain",
    amount: "54",
    counterpartyName: "Infomaniak",
    paymentMethod: "card",
    project: "association",
  };

  it("returns the normalised value", () => {
    expect(validateFinanceEntry(valid)).toMatchObject({
      ok: true,
      value: { amountCents: 5400, description: null, partyId: null, counterpartyName: "Infomaniak", vatCents: null, reimbursementStatus: "none" },
    });
  });

  it("reports one precise error per field", () => {
    const result = validateFinanceEntry({ date: "2026-02-30", type: "other", category: "", label: " ", amount: "x", paymentMethod: "gold", project: "" });
    expect(result).toEqual({
      ok: false,
      errors: {
        date: "invalidDate",
        type: "invalidChoice",
        category: "required",
        label: "required",
        amount: "invalidAmount",
        partyId: "required",
        paymentMethod: "invalidChoice",
        project: "required",
      },
    });
  });

  it("prefers a listed party over the free text name", () => {
    const partyId = "6f1c2b3a-0d4e-4f56-8a7b-9c0d1e2f3a4b";
    expect(validateFinanceEntry({ ...valid, partyId })).toMatchObject({ ok: true, value: { partyId, counterpartyName: null } });
  });

  it("rejects a VAT higher than the amount", () => {
    expect(validateFinanceEntry({ ...valid, vat: "60" })).toEqual({ ok: false, errors: { vat: "vatTooHigh" } });
    expect(validateFinanceEntry({ ...valid, vat: "0" })).toMatchObject({ ok: true, value: { vatCents: 0 } });
  });

  it("needs the currency and the original amount together", () => {
    expect(validateFinanceEntry({ ...valid, originalCurrency: "USD" })).toEqual({ ok: false, errors: { originalAmount: "currencyPair" } });
    expect(validateFinanceEntry({ ...valid, originalAmount: "10" })).toEqual({ ok: false, errors: { originalCurrency: "currencyPair" } });
    expect(validateFinanceEntry({ ...valid, originalCurrency: "EUR", originalAmount: "10" })).toEqual({
      ok: false,
      errors: { originalCurrency: "invalidChoice" },
    });
  });

  it("needs who advanced a reimbursable expense, and ignores it on income", () => {
    expect(validateFinanceEntry({ ...valid, reimbursementStatus: "pending" })).toEqual({ ok: false, errors: { advancedBy: "needsAdvancer" } });
    expect(
      validateFinanceEntry({ ...valid, type: "income", category: "donation", reimbursementStatus: "pending", taxReceiptNumber: "2026-001" }),
    ).toMatchObject({
      ok: true,
      value: { reimbursementStatus: "none", advancedBy: null, taxReceiptNumber: "2026-001" },
    });
  });
});

describe("validateParty", () => {
  it("requires a donor type for donors only", () => {
    expect(validateParty({ kind: "donor", name: "Mira" })).toEqual({ ok: false, errors: { donorType: "required" } });
    expect(validateParty({ kind: "provider", name: "Bunny", showNamePublicly: true })).toMatchObject({
      ok: true,
      value: { donorType: null, showNamePublicly: false },
    });
  });

  it("names an individual by first and last name, with an optional nickname", () => {
    expect(validateParty({ kind: "donor", donorType: "individual", firstName: "Mira" })).toEqual({ ok: false, errors: { lastName: "required" } });
    expect(validateParty({ kind: "donor", donorType: "individual", firstName: "Mira", lastName: "Stone", nickname: "Mimi" })).toMatchObject({
      ok: true,
      value: { name: "Mira Stone", firstName: "Mira", lastName: "Stone", nickname: "Mimi" },
    });
    expect(validateParty({ kind: "donor", donorType: "company", name: "Acme", nickname: "x" })).toMatchObject({
      ok: true,
      value: { name: "Acme", firstName: null, nickname: null },
    });
  });

  it("checks the email and the website", () => {
    expect(validateParty({ kind: "provider", name: "Bunny", email: "nope", website: "bunny" })).toEqual({
      ok: false,
      errors: { email: "invalidEmail", website: "invalidUrl" },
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

describe("validatePosition", () => {
  const filled = { ...EMPTY_POSITION, area: "design", title: "Designer", description: "Draws things" };

  it("reports the missing fields", () => {
    expect(validatePosition(EMPTY_POSITION)).toEqual({ ok: false, errors: { area: "required", title: "required", description: "required" } });
  });

  it("rejects an unknown area and a too long title", () => {
    expect(validatePosition({ ...filled, area: "cooking", title: "x".repeat(101) })).toEqual({
      ok: false,
      errors: { area: "invalidChoice", title: "tooLong" },
    });
  });

  it("accepts a complete position, open by default", () => {
    const result = validatePosition(filled);
    expect(result.ok && result.value.isOpen).toBe(true);
  });
});

describe("validateNews", () => {
  const valid = { status: "published", visibility: "public", showOnHome: true, title: "Title", excerpt: "Summary", content: "<p>Body</p>" };

  it("accepts a complete article", () => {
    expect(validateNews(valid)).toMatchObject({ ok: true });
  });

  it("reports an empty editor on the content", () => {
    expect(validateNews({ ...valid, content: "<p></p>" })).toEqual({ ok: false, errors: { content: "required" } });
  });

  it("rejects an unknown visibility", () => {
    expect(validateNews({ ...valid, visibility: "secret" })).toEqual({ ok: false, errors: { visibility: "invalidChoice" } });
  });

  it("never features an unlisted article on the home page", () => {
    const result = validateNews({ ...valid, visibility: "unlisted" });
    expect(result.ok && result.value.showOnHome).toBe(false);
  });
});
