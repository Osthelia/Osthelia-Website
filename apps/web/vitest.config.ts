import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Bundled by Vite, Node cannot resolve its import of "next/server".
  test: { include: ["src/**/*.test.ts"], server: { deps: { inline: ["next-intl"] } } },
});
