import { describe, expect, it } from "vitest";
import { getFinanceSummary, type FinanceEntry } from "./finance";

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
