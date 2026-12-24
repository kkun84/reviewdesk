import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { Result } from "effect"
import { newChanges, parseChangelog, unlinkedEntries } from "../../release/changelog.ts"
import { report, runAsCli, type CliRun } from "../shared/files.ts"
import { gitIn } from "../shared/git.ts"
import { changesUserFacing, incompatibleChange } from "./rule.ts"

const REPO_ROOT = resolve(import.meta.dirname, "../../..")

const NO_ENTRY_NEEDED = "none"

const BREAKING = "**Breaking:**"

const CHANGELOG = "CHANGELOG.md"

const NO_MERGE_BASE = `origin/mainとHEADの分岐点が、手元の履歴にありません。${CHANGELOG}に足した項目を分岐点と比べるので、git fetch --unshallowで全部の履歴を取ってから動かします`

const missingEntry = (files: ReadonlyArray<string>): string =>
  `製品のファイルが変わりましたが、${CHANGELOG}のUnreleasedに新しい項目がありません: ${files.join("、")}\n項目はリリースノートになります。${CHANGELOG}の「## [Unreleased]」に、何が変わったかを利用者の言葉で1行足してください。今の設定、結果ファイル、VS Codeのどれかが使えなくなるなら、項目の先頭に${BREAKING}を付けます\n利用者に見える変化が無いなら、その変更をしたコミットのメッセージの最後の段落に「Changelog: ${NO_ENTRY_NEEDED}」の行を足してください。外れるのは、この行のあるコミットが変えたファイルだけです。コミットしていない変更は外れません`

const missingBreaking = (changes: ReadonlyArray<string>): string =>
  `前の版と互換性の無い変更ですが、${CHANGELOG}のUnreleasedに増えた項目のどれも${BREAKING}で始まりません: ${changes.join("、")}\n今のVS Codeか保存済みの結果ファイルが使えなくなることを、利用者がリリースノートで気付けるように、それを伝える項目の先頭に${BREAKING}を付けてください`

const missingLink = (entry: string, pullRequest: string): string =>
  `${CHANGELOG}の項目の末尾にリンクがありません: ${entry}\n末尾に([#${pullRequest.split("/").at(-1)}](${pullRequest}))を足してください`

const linkReminder = (count: number): string =>
  `changelog: リンクの無い項目が${count}件あります。プルリクエストを作ったら、それぞれの末尾に([#番号](プルリクエストのURL))を足します。足りないと、プルリクエストのCIで失敗します\n`

type ReadFile = (path: string) => string | undefined

const openRepository = (root: string) => {
  const git = gitIn(root)
  const paths = (...args: ReadonlyArray<string>): ReadonlyArray<string> => git(...args, "-z").split("\0")
  const diff = (...commits: ReadonlyArray<string>): ReadonlyArray<string> => paths("diff", "--name-only", "--no-renames", ...commits)

  return {
    git,
    changedBetween: (before: string, after: string) => diff(before, after),
    changedSince: (commit: string) => [...diff(commit), ...paths("ls-files", "--others", "--exclude-standard")],
    inWorkTree: (path: string) => (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : undefined),
    at:
      (commit: string): ReadFile =>
      (path) =>
        git("ls-tree", "--name-only", commit, "--", path) === "" ? undefined : git("show", `${commit}:${path}`)
  }
}

type Repository = ReturnType<typeof openRepository>

const userFacing = (files: ReadonlyArray<string>, before: ReadFile, after: ReadFile): ReadonlyArray<string> =>
  files.filter((path) => changesUserFacing(path, { before: () => before(path), after: () => after(path) }))

interface Commit {
  readonly id: string
  readonly needsEntry: boolean
}

const commitsSince = ({ git }: Repository, base: string): ReadonlyArray<Commit> =>
  git(
    "log",
    "--no-show-signature",
    "--min-parents=1",
    "--max-parents=1",
    "--format=%H%x00%(trailers:key=Changelog,valueonly,unfold,separator=%x2C)",
    `${base}..HEAD`
  )
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => {
      const [id = "", note] = line.split("\0")

      return { id, needsEntry: note !== NO_ENTRY_NEEDED }
    })

const filesNeedingEntry = (repository: Repository, base: string): ReadonlyArray<string> => {
  const { at, changedBetween, changedSince, inWorkTree } = repository
  const commits = commitsSince(repository, base)

  const changedIn = (needsEntry: boolean): ReadonlyArray<string> =>
    commits
      .filter((commit) => commit.needsEntry === needsEntry)
      .flatMap(({ id }) => userFacing(changedBetween(`${id}^`, id), at(`${id}^`), at(id)))

  const needed = new Set([...userFacing(changedSince("HEAD"), at("HEAD"), inWorkTree), ...changedIn(true)])
  const excused = new Set(changedIn(false).filter((path) => !needed.has(path)))

  return userFacing(changedSince(base), at(base), inWorkTree).filter((path) => !excused.has(path))
}

const incompatibleChanges = ({ at, changedSince, inWorkTree }: Repository, base: string): ReadonlyArray<string> =>
  changedSince(base).flatMap((path) => incompatibleChange(path, { before: () => at(base)(path), after: () => inWorkTree(path) }) ?? [])

export const run = (root: string, pullRequest?: string): CliRun => {
  const repository = openRepository(root)
  const { git, at, inWorkTree } = repository

  if (git("for-each-ref", "refs/remotes/origin/main") === "") {
    return { output: "changelog: skipped, because origin/main is not fetched\n", exitCode: 0 }
  }

  const mergeBase = Result.try(() => git("merge-base", "origin/main", "HEAD").trim())

  if (Result.isFailure(mergeBase)) return report("changelog", [NO_MERGE_BASE])

  const base = mergeBase.success
  const { unreleased } = parseChangelog(inWorkTree(CHANGELOG) ?? "")
  const added = newChanges(unreleased, parseChangelog(at(base)(CHANGELOG) ?? "").unreleased).flatMap(({ entries }) => entries)
  const needingEntry = added.length === 0 ? filesNeedingEntry(repository, base) : []
  const incompatible = added.some((entry) => entry.startsWith(BREAKING)) ? [] : incompatibleChanges(repository, base)
  const unlinked = unlinkedEntries(unreleased)

  const { output, exitCode } = report("changelog", [
    ...(needingEntry.length === 0 ? [] : [missingEntry(needingEntry)]),
    ...(incompatible.length === 0 ? [] : [missingBreaking(incompatible)]),
    ...(pullRequest === undefined ? [] : unlinked.map((entry) => missingLink(entry, pullRequest)))
  ])

  return { output: pullRequest === undefined && unlinked.length > 0 ? `${output}${linkReminder(unlinked.length)}` : output, exitCode }
}

const currentPullRequest = (): string | undefined => {
  const number = /^refs\/pull\/(\d+)\//u.exec(process.env["GITHUB_REF"] ?? "")?.[1]

  return number === undefined ? undefined : `https://github.com/${process.env["GITHUB_REPOSITORY"]}/pull/${number}`
}

if (import.meta.main) {
  runAsCli(() => run(REPO_ROOT, currentPullRequest()))
}
