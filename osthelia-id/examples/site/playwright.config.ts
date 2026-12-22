import { defineConfig, devices } from "@playwright/test";

// Where the browser reaches the site. The server knows this host as the seeded `osthelia` site.
const siteUrl = process.env.E2E_SITE_URL ?? "http://osthelia.localhost:3002";
// The example site calls the internal API with this key. The server script gives it to the seeded site.
process.env.E2E_SERVICE_KEY ??= "e2e-service-key-only-for-the-example-site";
const serverPort = process.env.E2E_SERVER_PORT ?? "3100";
// Sites reach Osthelia ID on its internal port, for the /o-id rewrite and for the internal API.
const internalUrl = `http://127.0.0.1:${Number(serverPort) + 3}`;

export default defineConfig({
  testDir: "e2e",
  // The tests share one server and one database.
  workers: 1,
  fullyParallel: false,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  timeout: 30_000,
  use: { baseURL: siteUrl, ...devices["Desktop Chrome"], trace: "retain-on-failure" },
  // A server or site that already answers is used as it is, so the same tests can run against a server started elsewhere
  // (for example from another commit).
  webServer: [
    {
      command: "node ../../scripts/e2e-server.ts",
      url: `http://127.0.0.1:${serverPort}/health`,
      reuseExistingServer: true,
      timeout: 120_000,
      gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
    },
    {
      command: "npm run build:site && npm run start",
      url: "http://127.0.0.1:3002",
      reuseExistingServer: true,
      timeout: 240_000,
      env: { OSTHELIA_ID_INTERNAL_URL: internalUrl, OSTHELIA_ID_SERVICE_KEY: process.env.E2E_SERVICE_KEY },
      gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
    },
  ],
});
