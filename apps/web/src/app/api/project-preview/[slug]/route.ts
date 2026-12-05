import { getProject } from "@/lib/projects";

const DAY = 60 * 60 * 24;

/** Screenshot of a project website, taken by Microlink and refreshed once a day. */
export const revalidate = 86400; // Must be a literal, Next cannot evaluate expressions here

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // Only the websites of listed projects are ever requested
  const website = getProject(slug)?.links.find((link) => link.key === "website");
  if (!website) return new Response(null, { status: 404 });

  try {
    const query = new URLSearchParams({
      url: website.href,
      screenshot: "true",
      meta: "false",
      "viewport.width": "1280",
      "viewport.height": "800",
      type: "jpeg",
    });
    const apiKey = process.env.MICROLINK_API_KEY;
    const info = await fetch(`https://api.microlink.io/?${query}`, {
      headers: apiKey ? { "x-api-key": apiKey } : undefined,
      next: { revalidate: DAY },
      signal: AbortSignal.timeout(30_000),
    });
    const screenshotUrl = ((await info.json()) as { data?: { screenshot?: { url?: string } } }).data?.screenshot?.url;
    if (!info.ok || !screenshotUrl) return new Response(null, { status: 502 });

    const image = await fetch(screenshotUrl, { next: { revalidate: DAY }, signal: AbortSignal.timeout(30_000) });
    if (!image.ok) return new Response(null, { status: 502 });

    return new Response(image.body, {
      headers: {
        "Content-Type": image.headers.get("Content-Type") ?? "image/jpeg",
        "Cache-Control": `public, s-maxage=${DAY}, stale-while-revalidate=${DAY}`,
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
