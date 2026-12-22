import preact from "@preact/preset-vite";
import { defineConfig } from "vite";

// Served at /admin on the central host under a strict policy: scripts and styles are separate files, and nothing is
// inlined as a data: URL (img-src allows 'self' only).
export default defineConfig({
  root: "src",
  base: "/admin/",
  plugins: [preact()],
  resolve: { conditions: ["@osthelia/source"] },
  build: { outDir: "../dist", emptyOutDir: true, assetsInlineLimit: 0, cssCodeSplit: false },
});
