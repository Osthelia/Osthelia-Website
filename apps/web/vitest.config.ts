import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Workspace packages from their source, so tests need no build first.
  ssr: { resolve: { conditions: ["@osthelia/source"] } },
  resolve: { conditions: ["@osthelia/source"], alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Bundled by Vite, Node cannot resolve its import of "next/server".
  test: { include: ["src/**/*.test.ts"], server: { deps: { inline: ["next-intl"] } } },
});
