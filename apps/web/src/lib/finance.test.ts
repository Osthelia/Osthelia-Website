import { describe, expect, it } from "vitest";
import { getFinanceSummary, toPublicFinanceEntry, type FinanceEntry } from "./finance";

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
});
