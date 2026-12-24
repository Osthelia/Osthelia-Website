import { defineConfig } from "vitest/config";

export default defineConfig({
  // Workspace packages from their source, so tests need no build first.
  ssr: { resolve: { conditions: ["@osthelia/source"] } },
  resolve: { conditions: ["@osthelia/source"] },
  // Test files share one Postgres server: dropping their databases forces checkpoints that slow everything down.
  test: { include: ["src/**/*.test.ts"], hookTimeout: 60_000, testTimeout: 15_000 },
});
