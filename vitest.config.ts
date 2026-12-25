import { defineConfig } from "vitest/config"

const RUNTIMES = "scripts/runtimes-*.test.ts"

export default defineConfig({
  test: {
    projects: [
      { extends: true, test: { name: "unit", include: ["src/**/*.test.ts", "scripts/**/*.test.ts"], exclude: [RUNTIMES] } },
      { extends: true, test: { name: "runtimes", include: [RUNTIMES] } }
    ],
    environment: "node",
    isolate: false,
    ...(process.env["CI"] === undefined ? {} : { maxWorkers: "100%" }),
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
