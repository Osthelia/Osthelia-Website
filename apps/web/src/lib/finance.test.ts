import { describe, expect, it } from "vitest";
import {
  formatPieceNumber,
  getFinanceSummary,
  getPublicCounterparty,
  OTHER_RECEIPTS_FOLDER,
  pieceYearOf,
  receiptFolderName,
  toPublicFinanceEntry,
  type FinanceEntry,
} from "./finance";

const entry = (type: FinanceEntry["type"], amount: number): FinanceEntry => ({ date: "2026-01-01", type, category: "donation", label: "x", amount });

describe("getFinanceSummary", () => {
  it("sums income and expenses without float drift", () => {
    const summary = getFinanceSummary([entry("income", 0.1), entry("income", 0.2), entry("expense", 0.05)]);
    expect(summary).toEqual({ income: 0.3, expense: 0.05, balance: 0.25 });
  });

  it("returns a negative balance when expenses exceed income", () => {
    expect(getFinanceSummary([entry("expense", 10)]).balance).toBe(-10);
  });

  it("is zero for an empty ledger", () => {
    expect(getFinanceSummary([])).toEqual({ income: 0, expense: 0, balance: 0 });
  });
});

describe("account balance entries", () => {
  it("are flagged publicly and left out of the totals", () => {
    const paid = toPublicFinanceEntry({
      date: "2026-01-02",
      type: "expense",
      category: "infrastructure",
      label: "Bunny",
      description: null,
      amountCents: 300,
      sourceUrl: null,
      paymentMethod: "account_balance",
    });
    expect(paid.paidFromBalance).toBe(true);
    const topUp = { type: "expense", amount: 8.5 } as const;
    expect(getFinanceSummary([topUp, paid])).toEqual({ income: 0, expense: 8.5, balance: -8.5 });
  });
});

describe("toPublicFinanceEntry", () => {
  const row = { date: "2026-01-01", type: "expense", category: "software", label: "x", description: null, amountCents: 1234, sourceUrl: null } as const;

  it("converts cents to euros and omits empty optional fields", () => {
    expect(toPublicFinanceEntry(row)).toEqual({ date: "2026-01-01", type: "expense", category: "software", label: "x", amount: 12.34 });
  });

  it("keeps the description and receipt link, and drops internal fields", () => {
    const dbRow = { ...row, description: "d", sourceUrl: "https://example.org", id: "1", createdAt: new Date() };
    const result = toPublicFinanceEntry(dbRow);
    expect(result).toMatchObject({ description: "d", sourceUrl: "https://example.org" });
    expect(result).not.toHaveProperty("id");
    expect(result).not.toHaveProperty("createdAt");
  });

  it("links the anonymized receipt only when there is one", () => {
    expect(toPublicFinanceEntry({ ...row, id: "abc", receiptPublicFileId: "42" })).toMatchObject({ receiptUrl: "/api/receipts/abc" });
    expect(toPublicFinanceEntry({ ...row, id: "abc", receiptPublicFileId: null })).not.toHaveProperty("receiptUrl");
  });
});

describe("getPublicCounterparty", () => {
  it("always names a provider", () => {
    const party = { kind: "provider", name: "Bunny", showNamePublicly: false } as const;
    expect(getPublicCounterparty({ type: "expense", counterpartyName: null, party })).toBe("Bunny");
  });

  it("names a donor only when they agreed", () => {
    const base = { kind: "donor", name: "Mira" } as const;
    expect(getPublicCounterparty({ type: "income", counterpartyName: null, party: { ...base, showNamePublicly: true } })).toBe("Mira");
    expect(getPublicCounterparty({ type: "income", counterpartyName: null, party: { ...base, showNamePublicly: false } })).toBeUndefined();
  });

  it("shows the nickname, else the first name and last initial", () => {
    const base = { kind: "donor", name: "Mira Stone", firstName: "Mira", lastName: "stone", showNamePublicly: true } as const;
    expect(getPublicCounterparty({ type: "income", counterpartyName: null, party: base })).toBe("Mira S.");
    expect(getPublicCounterparty({ type: "income", counterpartyName: null, party: { ...base, nickname: "Mimi" } })).toBe("Mimi");
  });

  it("shows a free text name for expenses but never for income", () => {
    expect(getPublicCounterparty({ type: "expense", counterpartyName: "Local shop", party: null })).toBe("Local shop");
    expect(getPublicCounterparty({ type: "income", counterpartyName: "Mira", party: null })).toBeUndefined();
  });
});

describe("piece numbers and receipt folders", () => {
  it("counts the year of the document date, or of the payment without one", () => {
    expect(pieceYearOf({ date: "2026-01-03", documentDate: "2025-12-28" })).toBe(2025);
    expect(pieceYearOf({ date: "2026-01-03", documentDate: null })).toBe(2026);
  });

  it("pads the sequence", () => {
    expect(formatPieceNumber(2026, 7)).toBe("2026-0007");
    expect(formatPieceNumber(null, null)).toBeNull();
  });

  it("names the folder after the provider, or falls back to the shared one", () => {
    expect(receiptFolderName(" Bunny / CDN: EU ")).toBe("Bunny CDN EU");
    expect(receiptFolderName(null)).toBe(OTHER_RECEIPTS_FOLDER);
    expect(receiptFolderName("///")).toBe(OTHER_RECEIPTS_FOLDER);
  });
});
