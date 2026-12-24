import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const pagesDir = join(import.meta.dirname, "src");
const messagesDir = join(pagesDir, "assets/messages");
const load = async (file: string) => (await import(/* @vite-ignore */ join(messagesDir, file))).default as Record<string, string>;

describe("central page texts", () => {
  it("exist in every language", async () => {
    const keys = Object.keys(await load("en.js")).sort();
    for (const file of readdirSync(messagesDir)) {
      const messages = await load(file);
      expect(Object.keys(messages).sort(), file).toEqual(keys);
      for (const [key, text] of Object.entries(messages)) expect(text, `${file} ${key}`).not.toBe("");
    }
  });

  it("cover every key the pages use", async () => {
    const en = await load("en.js");
    for (const page of ["login", "consent", "passkey", "error", "register", "reset-password", "verify-email"]) {
      const html = readFileSync(join(pagesDir, page, "index.html"), "utf8");
      for (const [, key] of html.matchAll(/data-i18n(?:-label)?="(\w+)"/g)) expect(en, `${page} ${key}`).toHaveProperty([key!]);
    }
  });
});
