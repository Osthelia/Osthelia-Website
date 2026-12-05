import { describe, expect, it } from "vitest";
import { detectFields, findDates, findMoney, type TextItem } from "./detect";

/** One text piece per row, or several pieces side by side when a row is an array. */
function document(rows: (string | string[])[]): TextItem[] {
  return rows.flatMap((row, index) =>
    (Array.isArray(row) ? row : [row]).map((text, column) => ({ text, page: 0, rect: { x: 0.1 + column * 0.4, y: 0.05 + index * 0.03, w: 0.3, h: 0.02 } })),
  );
}

const field = (items: TextItem[], name: string, parties = [] as { id: string; name: string }[]) =>
  detectFields(items, parties).find((found) => found.field === name);

describe("findDates", () => {
  it("reads numeric, ISO and named dates as YYYY-MM-DD", () => {
    expect(findDates("27/11/2026")[0]?.iso).toBe("2026-11-27");
    expect(findDates("2026-11-27")[0]?.iso).toBe("2026-11-27");
    expect(findDates("27 novembre 2026")[0]?.iso).toBe("2026-11-27");
    expect(findDates("Nov 27, 2026")[0]?.iso).toBe("2026-11-27");
    expect(findDates("27th September 2026")[0]?.iso).toBe("2026-09-27");
  });

  it("goes day first unless the second number cannot be a month, and rejects impossible dates", () => {
    expect(findDates("03/04/2026")[0]?.iso).toBe("2026-04-03");
    expect(findDates("04/27/2026")[0]?.iso).toBe("2026-04-27");
    expect(findDates("31/02/2026")).toEqual([]);
  });
});

describe("findMoney", () => {
  it("reads both decimal styles and thousands separators, and skips percentages", () => {
    expect(findMoney("12,50 €")[0]?.cents).toBe(1250);
    expect(findMoney("$1,234.56")[0]?.cents).toBe(123456);
    expect(findMoney("1 234,56")[0]?.cents).toBe(123456);
    expect(findMoney("TVA 20,00% 2,10")).toHaveLength(1);
  });
});

describe("detectFields", () => {
  const french = document([
    "Infomaniak Network SA",
    ["Facture n°", "FA-2026-0042"],
    ["Date de la facture", "27/11/2026"],
    ["Date d'échéance", "10/12/2026"],
    ["Total HT", "45,00 €"],
    ["TVA 20%", "9,00 €"],
    ["Total TTC", "54,00 €"],
    "Payé par carte Visa",
  ]);

  it("finds the number, the invoice date, the totals, the payment and the provider", () => {
    const parties = [{ id: "p1", name: "Infomaniak" }];
    const found = Object.fromEntries(detectFields(french, parties).map((entry) => [entry.field, entry.value]));
    expect(found).toEqual({ documentNumber: "FA-2026-0042", documentDate: "2026-11-27", amount: "54.00", vat: "9.00", paymentMethod: "card", partyId: "p1" });
  });

  it("highlights the place where each value was read", () => {
    const amount = field(french, "amount");
    expect(amount?.rects).toHaveLength(1);
    expect(amount?.rects[0]?.y).toBeCloseTo(0.05 + 6 * 0.03, 5);
  });

  it("reads an English invoice with the label above the value", () => {
    const english = document(["Invoice number", "INV-889210", "Invoice date", "Nov 5, 2026", ["Amount due", "$12.00"]]);
    expect(field(english, "documentNumber")?.value).toBe("INV-889210");
    expect(field(english, "documentDate")?.value).toBe("2026-11-05");
  });

  it("fills the original amount, not the euro amount, for another currency", () => {
    const dollars = document([["Total", "$12.00"]]);
    expect(field(dollars, "amount")).toBeUndefined();
    expect(field(dollars, "originalCurrency")?.value).toBe("USD");
    expect(field(dollars, "originalAmount")?.value).toBe("12.00");
  });

  it("never takes a subtotal or a due date, and ignores a word that is not a number", () => {
    const tricky = document([["Invoice date", "2026-11-05"], ["Due date", "2026-12-05"], ["Subtotal", "10,00 €"], "Invoice details"]);
    expect(field(tricky, "documentDate")?.value).toBe("2026-11-05");
    expect(field(tricky, "amount")).toBeUndefined();
    expect(field(tricky, "documentNumber")).toBeUndefined();
  });

  it("reads a real kSuite style invoice: number under the title, VAT with its rate", () => {
    const real = document([
      "Invoice",
      "Infomaniak Network SA 8474300",
      "Due date : 26/11/2026",
      "Date : 27/10/2026",
      "VAT number: EU442008675",
      "Order N°8372003 (27/10/2026)",
      "Price EUR ex. VAT : 1.53",
      "VAT 20.0% : 0.31",
      "Total EUR incl. VAT : 1.84",
      "1.84 EUR Received on: 27/10/2026 at 18:02 (Credit card (Visa 4756))",
    ]);
    const found = Object.fromEntries(detectFields(real, []).map((entry) => [entry.field, entry.value]));
    expect(found).toEqual({ documentNumber: "8474300", documentDate: "2026-10-27", amount: "1.84", vat: "0.31", paymentMethod: "card" });
  });

  it("returns nothing for a document without text", () => {
    expect(detectFields([], [])).toEqual([]);
  });
});
