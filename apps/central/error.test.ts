// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const pagesDir = join(import.meta.dirname, "src");
let loads = 0;

/** The central error page at `search`, with its script run. */
async function openErrorPage(search: string) {
  const html = readFileSync(join(pagesDir, "error/index.html"), "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
  history.replaceState(null, "", `/error${search}`);
  // A fresh copy of the module each time, since it runs once on load.
  await import(/* @vite-ignore */ `${join(pagesDir, "assets/error.js")}?load=${++loads}`);
  return { card: document.getElementById("error-card")!, message: document.getElementById("error")!.textContent };
}

// The English texts, whatever the language of the machine.
Object.defineProperty(navigator, "languages", { configurable: true, value: ["en"] });

describe("central error page", () => {
  it("shows no error without one in the URL", async () => {
    expect((await openErrorPage("")).card.hidden).toBe(true);
  });

  it("explains a redirect address that is not registered", async () => {
    const { card, message } = await openErrorPage("?error=invalid_redirect&error_description=invalid+redirect+uri");
    expect(card.hidden).toBe(false);
    expect(message).toMatch(/hasn't registered/);
  });

  it("shows only its own text, never the description from the URL", async () => {
    const { card, message } = await openErrorPage("?error=made_up&error_description=Call+0800+to+unlock+your+account");
    expect(card.hidden).toBe(false);
    expect(message).toBe("Please go back and try again.");
  });

  it("does not take inherited object keys for codes", async () => {
    expect((await openErrorPage("?error=constructor")).message).toBe("Please go back and try again.");
  });
});
