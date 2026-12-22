import { defineConfig } from "vitest/config";

export default defineConfig({
  // Workspace packages from their source, so tests need no build first.
  ssr: { resolve: { conditions: ["@osthelia/source"] } },
  resolve: { conditions: ["@osthelia/source"] },
  // The admin app's components are Preact; the server only has .ts files.
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  test: {
    include: ["{apps,packages}/*/src/**/*.test.{ts,tsx}"],
  },
});
