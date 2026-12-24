import { defineConfig } from "tsdown";

const bundled = [
  "better-auth",
  "@better-auth/core",
  "@better-auth/passkey",
  "@better-fetch/fetch",
  "@simplewebauthn/browser",
  "better-call",
  "defu",
  "jose",
  "nanostores",
];

export default defineConfig({
  entry: ["src/next.ts", "src/client.ts", "src/react.ts", "src/server.ts"],
  format: "esm",
  platform: "neutral",
  dts: { tsc: { eager: true } },
  clean: true,
  // The contract is internal and never published: inline its code and types. Better Auth's client code is inlined
  // too, so sites install nothing else; its types never reach the declarations. jose checks access tokens on servers.
  deps: {
    alwaysBundle: ["@osthelia/id-contract", ...bundled],
    // A new dependency in the bundle is a decision, so the build says so.
    onlyBundle: bundled,
  },
});
