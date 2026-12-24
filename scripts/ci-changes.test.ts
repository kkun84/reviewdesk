import { describe, expect, it } from "vitest"
import { jobsNeededBy } from "./ci-changes.ts"

describe("プルリクエストの変更から、動かすジョブを決める", () => {
  it.each([
    "src/core/fix.ts",
    "src/layers/web/viewer/viewer.css",
    "e2e/fix.spec.ts",
    "skills/swarm-review/SKILL.md",
    "scripts/build.ts",
    "package.json",
    "pnpm-lock.yaml",
    ".github/workflows/ci.yml",
    "新しい種類のファイル.toml"
  ])("製品かE2Eに届きうるファイル(%s)が変われば、E2Eを動かす", (file) => {
    expect(jobsNeededBy(["README.md", file])).toStrictEqual({ e2e: true, nix: false })
  })

  it.each([
    "README.md",
    "tools/oxlint/anti-slop/UPSTREAM.md",
    "examples/ts-web/src/api.ts",
    "src/core/fix.test.ts",
    "scripts/ci-steps.test.ts",
    "scripts/lint/no-comments/rule.ts",
    "mutator.config.json",
    ".github/dependabot.yml",
    ".github/workflows/security.yml",
    ".github/settings/ruleset-main.json"
  ])("製品とE2Eに届かないファイル(%s)だけなら、E2Eを動かさない", (file) => {
    expect(jobsNeededBy([file])).toStrictEqual({ e2e: false, nix: false })
  })

  it.each(["flake.nix", "flake.lock", ".github/actions/setup-nix-e2e/action.yml"])(
    "Nixの環境のファイル(%s)が変われば、nixとE2Eを動かす",
    (file) => {
      expect(jobsNeededBy([file])).toStrictEqual({ e2e: true, nix: true })
    }
  )
})
