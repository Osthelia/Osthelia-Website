import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import prettier from "eslint-config-prettier/flat";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  // `apps/web/public/` holds built pages.
  // `legacy/` is the old static site and `design/` the Claude Design exports: reference material, not linted.
  globalIgnores([
    "**/node_modules/",
    "**/dist/",
    "**/build/",
    "**/.next/",
    "**/next-env.d.ts",
    "legacy/",
    "design/",
    "apps/web/public/",
    "**/test-results/",
    "**/playwright-report/",
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports", disallowTypeAnnotations: false }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-var": "error",
      "prefer-const": "error",
      "object-shorthand": "error",
    },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}", "packages/**/*.tsx"],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  // Pages of Osthelia ID, which run in the browser. The admin app is Preact.
  { files: ["apps/admin/src/**/*.{ts,tsx}", "apps/central/**/*.{js,ts}"], languageOptions: { globals: globals.browser } },
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    plugins: { "@next/next": nextPlugin },
    settings: { next: { rootDir: "apps/web" } },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
      // The app router has no pages directory
      "@next/next/no-html-link-for-pages": "off",
    },
  },
  // Last, so no rule fights with the formatter
  prettier,
);
