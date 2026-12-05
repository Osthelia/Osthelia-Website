import { describe, expect, it } from "vitest";
import { filterOptions, type ComboboxOption } from "@osthelia/dashboard-ui/components/combobox";

const options: ComboboxOption[] = [
  { value: "p-1", label: "Luna", description: "Aurora", keywords: ["8821"] },
  { value: "p-2", label: "Éclair", keywords: ["9034"] },
  { value: "p-3", label: "Lunatic", keywords: ["7710"] },
];

describe("filterOptions", () => {
  it("returns everything for an empty query", () => {
    expect(filterOptions(options, "  ")).toHaveLength(3);
  });

  it("matches by label, id and keyword, ignoring case and accents", () => {
    expect(filterOptions(options, "eclair").map((o) => o.value)).toEqual(["p-2"]);
    expect(filterOptions(options, "P-3").map((o) => o.value)).toEqual(["p-3"]);
    expect(filterOptions(options, "8821").map((o) => o.value)).toEqual(["p-1"]);
  });

  it("requires every word to match and ranks exact matches first", () => {
    expect(filterOptions(options, "luna aurora").map((o) => o.value)).toEqual(["p-1"]);
    expect(filterOptions(options, "luna").map((o) => o.value)).toEqual(["p-1", "p-3"]);
  });
});
