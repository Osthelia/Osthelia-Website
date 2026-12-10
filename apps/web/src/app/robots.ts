import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// AI training and AI assistant crawlers, refused site-wide.
const AI_BOTS = [
  "GPTBot",
  "ChatGPT-User",
  "OAI-SearchBot",
  "ClaudeBot",
  "Claude-User",
  "Claude-SearchBot",
  "anthropic-ai",
  "Google-Extended",
  "GoogleOther",
  "Applebot-Extended",
  "CCBot",
  "PerplexityBot",
  "Perplexity-User",
  "Bytespider",
  "meta-externalagent",
  "meta-externalfetcher",
  "FacebookBot",
  "Amazonbot",
  "cohere-ai",
  "cohere-training-data-crawler",
  "Diffbot",
  "YouBot",
  "AI2Bot",
  "Ai2Bot-Dolma",
  "DuckAssistBot",
  "MistralAI-User",
  "PanguBot",
  "Timpibot",
  "omgili",
  "omgilibot",
  "ImagesiftBot",
  "Kangaroo Bot",
  "img2dataset",
  "webzio-extended",
];

// SEO tools and generic scrapers, refused site-wide.
const SCRAPER_BOTS = [
  "AhrefsBot",
  "SemrushBot",
  "MJ12bot",
  "DotBot",
  "BLEXBot",
  "DataForSeoBot",
  "SeekportBot",
  "PetalBot",
  "magpie-crawler",
  "Scrapy",
  "python-requests",
  "Go-http-client",
  "curl",
  "Wget",
];

// Private areas, with and without a locale prefix (the default locale has none).
const PRIVATE_PATHS = ["/api/", "/dashboard", "/*/dashboard"];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: [...AI_BOTS, ...SCRAPER_BOTS], disallow: "/" },
      { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
