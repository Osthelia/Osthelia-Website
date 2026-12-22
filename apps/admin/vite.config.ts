import { fileURLToPath } from "node:url";
import preact from "@preact/preset-vite";
import { defineConfig } from "vitest/config";

// Built into the website, which serves it at /admin under a strict policy (apps/web/osthelia-id.mjs): scripts and styles
// are separate files, and nothing is inlined as a data: URL (img-src allows 'self' only).
export default defineConfig({
  root: "src",
  base: "/admin/",
  plugins: [preact()],
  // The types and error codes of the API, from its source.
  resolve: { alias: { "@osthelia/id-contract": fileURLToPath(new URL("../../osthelia-id/packages/contract/src/index.ts", import.meta.url)) } },
  build: { outDir: "../../web/public/admin", emptyOutDir: true, assetsInlineLimit: 0, cssCodeSplit: false },
});
