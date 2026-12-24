import { execFileSync } from "node:child_process"

const OUTSIDE_PRODUCT_AND_E2E: ReadonlyArray<RegExp> = [
  /^(?!skills\/).*\.md$/u,
  /^(?:examples|scripts\/lint|scripts\/mutation-summary|\.github\/settings)\//u,
  /^(?:src|scripts)\/.*\.test\.ts$/u,
  /^mutator\.[a-z]+\.json$/u,
  /^\.github\/(?:dependabot|workflows\/(?:mutation|security))\.yml$/u
]

const NIX_ENVIRONMENT: ReadonlyArray<RegExp> = [/^flake\.(?:nix|lock)$/u, /^\.github\/actions\//u]

const matches = (patterns: ReadonlyArray<RegExp>, file: string): boolean => patterns.some((pattern) => pattern.test(file))

interface NeededJobs {
  readonly e2e: boolean
  readonly nix: boolean
}

export const jobsNeededBy = (files: ReadonlyArray<string>): NeededJobs => ({
  e2e: files.some((file) => !matches(OUTSIDE_PRODUCT_AND_E2E, file)),
  nix: files.some((file) => matches(NIX_ENVIRONMENT, file))
})

if (import.meta.main) {
  const changed = execFileSync("git", ["diff", "-z", "--no-renames", "--name-only", "HEAD^1", "HEAD"], { encoding: "utf8" })

  for (const [job, needed] of Object.entries(jobsNeededBy(changed.split("\0").filter((file) => file !== "")))) {
    console.log(`${job}=${needed}`)
  }
}
