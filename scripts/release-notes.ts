import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { formatNotes, newChanges, parseChangelog } from "./release/changelog.ts"

const { values } = parseArgs({ options: { since: { type: "string" } } })
const root = new URL("../", import.meta.url)

const current = parseChangelog(readFileSync(new URL("CHANGELOG.md", root), "utf8"))

if (current.problems.length > 0) throw new Error(`CHANGELOG.mdの書き方に問題があります。\n${current.problems.join("\n")}`)

const previous =
  values.since === undefined
    ? []
    : parseChangelog(execFileSync("git", ["show", `${values.since}:CHANGELOG.md`], { cwd: root, encoding: "utf8" })).unreleased

process.stdout.write(formatNotes(newChanges(current.unreleased, previous)))
