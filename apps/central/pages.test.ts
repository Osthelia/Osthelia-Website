import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const pagesDir = join(import.meta.dirname, "src");

const files = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)],
  );

describe("login pages", () => {
  it("meet the strict policy (apps/web/osthelia-id.mjs): no inline script, style or event handler", () => {
    const pages = files(pagesDir).filter((file) => file.endsWith(".html"));
    expect(pages.length).toBeGreaterThanOrEqual(3);
    for (const page of pages) {
      const html = readFileSync(page, "utf8");
      const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)];
      for (const [, attributes] of scripts) expect(attributes, page).toMatch(/\bsrc="\/assets\/[\w-]+\.js"/);
      expect(html, page).not.toMatch(/<script\b[^>]*>\s*[^<\s]/i);
      expect(html, page).not.toMatch(/<style\b/i);
      expect(html, page).not.toMatch(/\sstyle\s*=/i);
      expect(html, page).not.toMatch(/\son[a-z]+\s*=/i);
      expect(html, page).not.toMatch(/javascript:/i);
      expect(html, page).not.toMatch(/(?:src|href)="https?:/i);
    }
  });

  it("loads nothing from another origin and builds no markup from strings", () => {
    for (const script of files(pagesDir).filter((file) => file.endsWith(".js"))) {
      const code = readFileSync(script, "utf8");
      expect(code, script).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
      expect(code, script).not.toMatch(/https?:\/\//);
    }
  });

  it("have a footer with the legal links, hidden until they are known", () => {
    for (const page of ["login", "consent", "passkey", "register", "reset-password", "verify-email"]) {
      const html = readFileSync(join(pagesDir, page, "index.html"), "utf8");
      expect(html, page).toMatch(/<footer id="legal"[^>]*\shidden/);
      expect(html, page).toContain('src="/assets/legal.js"');
    }
  });
});
