import { fileURLToPath } from "node:url";
import path from "node:path";
import createNextIntlPlugin from "next-intl/plugin";
import * as ostheliaId from "./osthelia-id.mjs";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Standalone server bundle for Docker: only the traced node_modules subset is copied, see the Dockerfile.
  output: "standalone",
  // Monorepo: trace file dependencies from the repo root, so hoisted workspace deps resolve.
  outputFileTracingRoot: path.join(__dirname, "../../"),
  poweredByHeader: false,
  // The database package ships as TypeScript source.
  transpilePackages: ["@osthelia/db"],
  // Uploads go through server actions, up to two files of 10 MB each (receipts, CDN pictures).
  // The proxy cuts request bodies at its own limit, which has to match.
  experimental: { serverActions: { bodySizeLimit: "22mb" }, proxyClientMaxBodySize: "22mb" },
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  // Build-time CDN host for /_next/static. Unset = served by the app itself.
  assetPrefix: process.env.ASSET_PREFIX || undefined,
  async headers() {
    return [
      ...(process.env.ASSET_PREFIX ? [{ source: "/_next/static/:path*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] }] : []),
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "X-Frame-Options", value: "DENY" },
          // Pages get a policy with a nonce from src/proxy.ts instead, this covers what the proxy skips.
          { key: "Content-Security-Policy", value: "script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" },
        ],
      },
      ...ostheliaId.headers,
    ];
  },
  async redirects() {
    return ostheliaId.redirects;
  },
  async rewrites() {
    return { beforeFiles: ostheliaId.rewrites };
  },
};

export default withNextIntl(nextConfig);
