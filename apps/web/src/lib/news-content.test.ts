import { describe, expect, it } from "vitest";
import { hasNewsContent, newsImageKeys, sanitizeNewsContent } from "./news-content";

describe("sanitizeNewsContent", () => {
  it("keeps what the editor produces", () => {
    expect(sanitizeNewsContent("<h2>Title</h2><p><strong>Bold</strong> text</p>")).toBe("<h2>Title</h2><p><strong>Bold</strong> text</p>");
  });

  it("drops scripts and event handlers", () => {
    const html = sanitizeNewsContent('<p onclick="x()">Hi</p><script>alert(1)</script>');
    expect(html).toBe("<p>Hi</p>");
  });

  it("opens links safely and refuses javascript links", () => {
    expect(sanitizeNewsContent('<a href="https://osthelia.org">a</a>')).toContain('rel="noopener noreferrer nofollow"');
    expect(sanitizeNewsContent('<a href="javascript:alert(1)">a</a>')).not.toContain("javascript");
  });

  it("only keeps pictures served over https", () => {
    expect(sanitizeNewsContent('<img src="https://cdn.osthelia.org/a.webp">')).toContain("<img");
    expect(sanitizeNewsContent('<img src="data:image/png;base64,AAA">')).toBe("");
  });
});

describe("hasNewsContent", () => {
  it("is false for an empty editor", () => {
    expect(hasNewsContent("<p></p>")).toBe(false);
    expect(hasNewsContent("<p>&nbsp;</p>")).toBe(false);
  });

  it("is true with text or a picture", () => {
    expect(hasNewsContent("<p>Hello</p>")).toBe(true);
    expect(hasNewsContent('<img src="https://x/y.webp">')).toBe(true);
  });
});

describe("newsImageKeys", () => {
  it("lists each news picture once", () => {
    const html = '<img src="https://cdn/Osthelia/news/a1-b2.webp?v=1"><img src="https://cdn/Osthelia/news/a1-b2.webp?v=2"><img src="https://x/y.png">';
    expect(newsImageKeys(html)).toEqual(["Osthelia/news/a1-b2.webp"]);
  });
});
