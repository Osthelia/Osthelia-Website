import sanitizeHtml from "sanitize-html";

/** Tags the editor can produce, anything else is dropped on save. */
const ALLOWED_TAGS = ["p", "br", "strong", "em", "u", "s", "h2", "h3", "ul", "ol", "li", "blockquote", "a", "img", "code", "pre", "hr"];

const IMAGE_HOST = /^https:\/\//;

/** Cleans the HTML of an article. The editor is not trusted, so this runs on the server for every save. */
export function sanitizeNewsContent(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: { a: ["href", "target", "rel"], img: ["src", "alt"] },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: { img: ["https"] },
    exclusiveFilter: (frame) => frame.tag === "img" && !IMAGE_HOST.test(frame.attribs.src ?? ""),
    transformTags: { a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer nofollow" }, true) },
  });
}

const NEWS_IMAGE_KEY = /Osthelia\/news\/[0-9a-f-]+\.webp/g;

/** CDN keys of the pictures used in an article. */
export function newsImageKeys(html: string): string[] {
  return [...new Set(html.match(NEWS_IMAGE_KEY) ?? [])];
}

/** False for an empty editor, which still outputs "<p></p>". */
export function hasNewsContent(html: string): boolean {
  return (
    html.includes("<img") ||
    sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })
      .replace(/&nbsp;/g, " ")
      .trim().length > 0
  );
}
