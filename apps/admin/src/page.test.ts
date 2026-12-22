import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

it("has a page that meets the strict policy: one external script, no inline code", () => {
  const html = readFileSync(join(import.meta.dirname, "index.html"), "utf8");

  expect([...html.matchAll(/<script\b([^>]*)>/gi)].map(([, attributes]) => attributes)).toEqual([expect.stringMatching(/\bsrc="\.\/main\.tsx"/)]);
  expect(html).not.toMatch(/<script\b[^>]*>\s*[^<\s]/i);
  expect(html).not.toMatch(/<style\b|\sstyle\s*=|\son[a-z]+\s*=|javascript:/i);
});
