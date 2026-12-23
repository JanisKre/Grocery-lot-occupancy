import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@shared": resolve(__dirname, "src/shared"),
      "@renderer": resolve(__dirname, "src/renderer/src"),
      "@studio": resolve(__dirname, "src/studio"),
    },
  },
  test: {
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    environment: "node",
    // The tests that compute the whole example take 1 to 5 s on a laptop and
    // several times that on the Windows runner; the default is 5 s.
    testTimeout: 30_000,
    // The HTTP service's host check is on by default (fail closed); tests
    // use made-up hosts and switch it off here.
    setupFiles: ["src/main/services/core/egress.test-setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov", "json-summary"],
      reportsDirectory: "coverage",
      // Every source file counts, also those no test loads: without this the
      // figure only described the files that already had tests.
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.d.ts",
        "src/**/*.{test,spec}.{ts,tsx}",
        "src/renderer/src/components/ui/**",
        "src/renderer/src/main.tsx",
        "src/studio/main.tsx",
        "src/site/main.tsx",
        "src/site/demo/main.tsx",
      ],
      // A ratchet against regression, set just below what was measured over
      // all source files: raise them when coverage rises, never lower them to
      // make a change pass.
      thresholds: {
        lines: 75,
        functions: 70,
        statements: 74,
        branches: 65,
      },
    },
  },
});
