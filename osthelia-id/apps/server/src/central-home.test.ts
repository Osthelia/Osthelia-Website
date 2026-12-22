// @vitest-environment jsdom
/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const pagesDir = join(import.meta.dirname, "../../central/src");
let loads = 0;

/** The central home page at `search`, with its script run. */
async function openHome(search: string) {
  const html = readFileSync(join(pagesDir, "index.html"), "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
  history.replaceState(null, "", `/${search}`);
  // A fresh copy of the module each time, since it runs once on load.
  await import(/* @vite-ignore */ `${join(pagesDir, "assets/home.js")}?load=${++loads}`);
  return { card: document.getElementById("error-card")!, message: document.getElementById("error")!.textContent };
}

describe("central home page", () => {
  it("shows no error without one in the URL", async () => {
    expect((await openHome("")).card.hidden).toBe(true);
  });

  it("explains a redirect address that is not registered", async () => {
    const { card, message } = await openHome("?error=invalid_redirect&error_description=invalid+redirect+uri");
    expect(card.hidden).toBe(false);
    expect(message).toMatch(/hasn't registered/);
  });

  it("shows only its own text, never the description from the URL", async () => {
    const { card, message } = await openHome("?error=made_up&error_description=Call+0800+to+unlock+your+account");
    expect(card.hidden).toBe(false);
    expect(message).toBe("Please go back and try again.");
  });

  it("does not take inherited object keys for codes", async () => {
    expect((await openHome("?error=constructor")).message).toBe("Please go back and try again.");
  });
});
