import { dirname, normalize, relative, resolve } from "node:path"
import { parseArgs } from "node:util"
import { AFTER_DIR, BEFORE_DIR, CHANGES_FILE, DIFF_FILE } from "../../core/manifest.ts"
import { normalizePath } from "../../core/paths.ts"
import { beginRun } from "../../services/begin-run.ts"
import { checkRun, finishRun, type CheckResult, type FinishResult } from "../../services/finish-run.ts"
import { DEFAULT_HISTORY_FOLDER } from "../../services/settings.ts"
import { fromCwd, run, usage, type CliResult } from "./cli-result.ts"
import { nodeFileStoreLayer } from "./file-store.ts"
import { reviewBoard, type ReviewBoardOutput } from "./review-board.ts"

type BeginOutput = {
  readonly ok: true
  readonly kind: "paths" | "diff"
  readonly workDirectory: string
  readonly criteria: ReadonlyArray<{
    readonly id: string
    readonly shortDescription: string
    readonly file: string
    readonly findings: string
  }>
} & (
  | { readonly targets: ReadonlyArray<string> }
  | { readonly beforeDirectory: string; readonly afterDirectory: string; readonly diffFile: string; readonly changesFile: string }
)

type CliOutput = BeginOutput | ({ readonly ok: true } & CheckResult) | ({ readonly ok: true } & FinishResult) | ReviewBoardOutput

const parse = (args: ReadonlyArray<string>) =>
  parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      diff: { type: "boolean", default: false },
      criteria: { type: "string" },
      history: { type: "string", default: DEFAULT_HISTORY_FOLDER },
      partial: { type: "boolean", default: false },
      server: { type: "string" },
      "review-request": { type: "string" }
    }
  })

type Parsed = ReturnType<typeof parse>

const begin = (
  { values, positionals }: Parsed,
  layer: ReturnType<typeof nodeFileStoreLayer>,
  version: string,
  cwd: string
): Promise<CliResult<CliOutput>> => {
  if (values.criteria === undefined) {
    return usage("--criteriaで観点のフォルダを指定してください")
  }

  if (values.diff && positionals.length > 0) {
    return usage("--diffには対象を指定しません。差分と変更の一覧は、beginの後でdiffFileとchangesFileに書きます")
  }

  const effect = beginRun({
    subject: values.diff ? { kind: "diff" } : { kind: "paths", targets: positionals.map((path) => fromCwd(cwd, path)) },
    criteriaFolder: values.criteria,
    historyFolder: values.history,
    tool: { name: "swarm-review", version }
  })

  return run(effect, layer, ({ workDirectory, manifest }) => {
    const inWork = (path: string): string => normalize(`${workDirectory}/${path}`)

    return {
      ok: true,
      kind: manifest.kind,
      workDirectory: normalize(workDirectory),
      ...(manifest.kind === "diff"
        ? {
            beforeDirectory: inWork(BEFORE_DIR),
            afterDirectory: inWork(AFTER_DIR),
            diffFile: inWork(DIFF_FILE),
            changesFile: inWork(CHANGES_FILE)
          }
        : { targets: manifest.targets.map((target) => target.path) }),
      criteria: manifest.criteria.map((criterion) => ({
        id: criterion.id,
        shortDescription: criterion.shortDescription,
        file: inWork(criterion.snapshot),
        findings: inWork(criterion.findings)
      }))
    }
  })
}

const finish = (
  { values, positionals }: Parsed,
  layer: ReturnType<typeof nodeFileStoreLayer>,
  cwd: string
): Promise<CliResult<CliOutput>> => {
  const [given, ...extra] = positionals

  if (given === undefined || extra.length > 0) {
    return usage("finishには作業フォルダを1つだけ指定してください")
  }

  const workDirectory = normalizePath(resolve(cwd, given))

  return run(finishRun({ workDirectory, partial: values.partial }), layer, (result) => ({ ok: true, ...result }))
}

const FINDINGS_EXTENSION = ".jsonl"

const check = ({ positionals }: Parsed, layer: ReturnType<typeof nodeFileStoreLayer>, cwd: string): Promise<CliResult<CliOutput>> => {
  const [given, ...extra] = positionals

  if (given === undefined || extra.length > 0) {
    return usage("checkには作業フォルダか指摘ファイルを1つだけ指定してください")
  }

  const path = resolve(cwd, given)
  const isFindings = path.endsWith(FINDINGS_EXTENSION)
  const workDirectory = isFindings ? dirname(dirname(path)) : path
  const findings = isFindings ? normalizePath(relative(workDirectory, path)) : undefined

  return run(checkRun({ workDirectory: normalizePath(workDirectory), findings }), layer, (result) => ({
    ok: true,
    ...result
  }))
}

export const main = (argv: ReadonlyArray<string>, cwd: string, version: string): Promise<CliResult<CliOutput>> => {
  const [command, ...rest] = argv
  let parsed: Parsed

  try {
    parsed = parse(rest)
  } catch (error) {
    return usage(error instanceof Error ? error.message : String(error))
  }

  const layer = nodeFileStoreLayer(cwd)

  if (command === "begin") {
    return begin(parsed, layer, version, cwd)
  }

  if (command === "check") {
    return check(parsed, layer, cwd)
  }

  if (command === "review-board") {
    return reviewBoard(parsed.values.server, parsed.values["review-request"], parsed.positionals, layer, cwd)
  }

  return command === "finish" ? finish(parsed, layer, cwd) : usage(`知らないコマンドです: ${command ?? "(なし)"}`)
}
