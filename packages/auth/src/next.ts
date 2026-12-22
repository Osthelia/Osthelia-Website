import { trimTrailingSlashes } from "./url.ts";

export interface OstheliaOptions {
  /** Osthelia ID's in-cluster URL, for example `http://osthelia-id:3003`. */
  internalUrl: string | undefined;
}

interface Rewrite {
  source: string;
  destination: string;
}

type RewriteGroups = { beforeFiles?: Rewrite[]; afterFiles?: Rewrite[]; fallback?: Rewrite[] };
type Rewrites = Rewrite[] | RewriteGroups;

// Only the part of Next's config this function touches, so the package needs no dependency on `next`.
interface ConfigWithRewrites {
  rewrites?: () => Rewrites | Promise<Rewrites>;
}

/**
 * Forwards `/o-id/*` on the site's own domain to Osthelia ID, keeping the
 * browser's host. Existing `rewrites` of the config are kept.
 *
 * The CDN in front of the site must never cache `/o-id/*` and must pass cookies
 * and headers through unchanged.
 */
export function withOsthelia<T extends ConfigWithRewrites>(
  nextConfig: T,
  { internalUrl }: OstheliaOptions,
): Omit<T, "rewrites"> & { rewrites: () => Promise<RewriteGroups> } {
  if (!internalUrl) throw new Error("withOsthelia: internalUrl is required (the in-cluster URL of Osthelia ID)");
  const idRewrite: Rewrite = { source: "/o-id/:path*", destination: `${trimTrailingSlashes(internalUrl)}/o-id/:path*` };

  return {
    ...nextConfig,
    async rewrites() {
      const existing = (await nextConfig.rewrites?.()) ?? [];
      // Next's proxy sends the original host as `x-forwarded-host`. The rule goes first
      // so a site page can never shadow `/o-id`.
      if (Array.isArray(existing)) return { beforeFiles: [idRewrite], afterFiles: existing };
      return { ...existing, beforeFiles: [idRewrite, ...(existing.beforeFiles ?? [])] };
    },
  };
}
