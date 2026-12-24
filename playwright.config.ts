import { defineConfig } from "@playwright/test"

const CI_WORKERS = process.platform === "win32" ? 1 : 2

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  globalSetup: "./e2e/global-setup.ts",
  forbidOnly: process.env["CI"] !== undefined,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 45_000 },
  fullyParallel: true,
  workers: process.env["CI"] === undefined ? "50%" : CI_WORKERS,
  reporter: process.env["CI"] === undefined ? "list" : [["list"], ["github"]],
  use: { trace: "retain-on-failure" }
})
