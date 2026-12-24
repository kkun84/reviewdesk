import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { lintFiles, listFiles, runAsCli, type CliRun } from "../shared/files.ts"
import { findJaSpaces, hasProse, removeJaSpaces } from "./rule.ts"

const REPO_ROOT = resolve(import.meta.dirname, "../../..")
const FIX = "--fix"

const fix = (file: string): number => {
  const source = readFileSync(file, "utf8")
  const fixed = removeJaSpaces(file, source)

  if (fixed !== source) writeFileSync(file, fixed)

  return source.length - fixed.length
}

const fixFiles = (paths: ReadonlyArray<string>): CliRun => {
  const counts = listFiles(paths, REPO_ROOT)
    .filter((file) => hasProse(file))
    .map((file) => fix(file))

  const total = counts.reduce((sum, count) => sum + count, 0)
  const changed = counts.filter((count) => count > 0).length

  return { output: `ja-space: fixed ${total} violation(s) in ${changed} file(s)\n`, exitCode: 0 }
}

export const run = (args: ReadonlyArray<string>): CliRun =>
  args.includes(FIX) ? fixFiles(args.filter((arg) => arg !== FIX)) : lintFiles("ja-space", args, REPO_ROOT, hasProse, findJaSpaces)

if (import.meta.main) {
  runAsCli(run)
}
