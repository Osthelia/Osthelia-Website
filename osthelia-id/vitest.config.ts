import { defineConfig } from "vitest/config";

export default defineConfig({
  // Workspace packages from their source, so tests need no build first.
  ssr: { resolve: { conditions: ["@osthelia/source"] } },
  resolve: { conditions: ["@osthelia/source"] },
  test: {
    include: ["{apps,packages}/*/src/**/*.test.{ts,tsx}"],
  },
});
