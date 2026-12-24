import { configDefaults, defineConfig } from "vitest/config"

const RUNTIMES_TESTS = process.env["SKIP_RUNTIMES_TESTS"] === "true" ? ["scripts/runtimes-*.test.ts"] : []

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    exclude: [...configDefaults.exclude, ...RUNTIMES_TESTS],
    environment: "node",
    isolate: false,
    env: { TZ: "Asia/Tokyo" },
    passWithNoTests: false,
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "html"],
      reportsDirectory: "coverage",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/entrypoints/**", "src/layers/vscode/**", "src/layers/node/**"],
      thresholds: {
        "src/core/**": {
          lines: 90,
          branches: 90,
          functions: 90,
          statements: 90
        }
      }
    }
  }
})
