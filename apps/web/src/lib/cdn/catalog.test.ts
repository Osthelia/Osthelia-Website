import { describe, expect, it } from "vitest";
import { assetKey, assetName, getCategory, logoKey, validateAsset, validateLogo } from "./catalog";

const agents = getCategory("agents")!;
const wins = getCategory("wins")!;
const png = (name = "a.png") => new File([new Uint8Array([1])], name, { type: "image/png" });

describe("CDN catalog", () => {
  it("builds the same keys as the widgets", () => {
    expect(assetKey(agents, "icon", assetName(agents, "KAY/O"))).toBe("valorant/agents/icon/kayo.webp");
    expect(assetKey(wins, "", assetName(wins, "Bomb defused"))).toBe("valorant/wins/bomb_defused.webp");
    expect(logoKey("Osthelia", "black", 250)).toBe("Osthelia/logo/black/250x250.webp");
  });

  it("asks every picture for a new element and at least one for an existing one", () => {
    expect(validateAsset(agents, "Jett", { icon: png() }, true)).toEqual({ artwork: "required" });
    expect(validateAsset(agents, "Jett", { icon: png() }, false)).toEqual({});
    expect(validateAsset(agents, "Jett", {}, false)).toEqual({ icon: "required", artwork: "required" });
  });

  it("refuses a name without letters and a wrong file type", () => {
    const text = new File(["x"], "a.txt", { type: "text/plain" });
    expect(validateAsset(wins, "///", { image: text }, true)).toEqual({ name: "invalidSlug", image: "invalidImage" });
    expect(validateLogo({ owner: "Nope", variant: "", file: null })).toEqual({ owner: "invalidChoice", variant: "required", file: "required" });
  });

  it("keeps the name of a listed file", () => {
    expect(validateAsset(wins, "///", { image: png() }, false, true)).toEqual({});
  });
});
