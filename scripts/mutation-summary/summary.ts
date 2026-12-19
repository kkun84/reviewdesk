import { Schema } from "effect"

const Position = Schema.Struct({ line: Schema.Int, column: Schema.Int })

const Status = Schema.Literals(["Killed", "Timeout", "RuntimeError", "Survived", "NoCoverage", "CompileError", "Ignored", "Pending"])

type Status = typeof Status.Type

type Kind = "検出" | "未検出" | "対象外"

const statusMeanings: Record<Status, { readonly kind: Kind; readonly meaning: string }> = {
  Killed: { kind: "検出", meaning: "テストが落ちた" },
  Timeout: { kind: "検出", meaning: "時間切れになった" },
  RuntimeError: { kind: "検出", meaning: "テストの外で実行が壊れた" },
  Survived: { kind: "未検出", meaning: "テストが全部通った" },
  NoCoverage: { kind: "未検出", meaning: "どのテストも実行しない" },
  CompileError: { kind: "対象外", meaning: "型検査を通らない" },
  Ignored: { kind: "対象外", meaning: "等価と記録したか、検査から外した" },
  Pending: { kind: "対象外", meaning: "差分の外か、時間の上限を超えて実行していない" }
}

const Mutant = Schema.Struct({
  id: Schema.String,
  status: Status,
  replacement: Schema.optional(Schema.String),
  location: Schema.Struct({ start: Position, end: Position })
})

const Finding = Schema.Struct({
  kind: Schema.String,
  message: Schema.String,
  key: Schema.optional(Schema.String),
  gap: Schema.optional(Schema.String)
})

const Report = Schema.fromJsonString(
  Schema.Struct({
    files: Schema.Record(Schema.String, Schema.Struct({ source: Schema.String, mutants: Schema.Array(Mutant) })),
    findings: Schema.Array(Finding)
  })
)

type Report = typeof Report.Type

export const decodeReport = Schema.decodeSync(Report)

const gapNames = new Map([
  ["notDetected", "値は変わるが、落ちるテストが無い"],
  ["notInfected", "テストは実行するが、値の変わる入力が無い"],
  ["notReached", "どのテストも実行しない"]
])

const maxCodeLength = 80

const sourceOf = (source: string, mutant: typeof Mutant.Type): string => {
  const lines = source.split(/\r\n|\r|\n/u)
  const { start, end } = mutant.location
  const picked = lines.slice(start.line - 1, end.line)
  const last = picked.length - 1

  const text = picked
    .map((line, index) => line.slice(index === 0 ? start.column - 1 : 0, index === last ? end.column - 1 : undefined))
    .join(" ")
    .replaceAll(/\s+/gu, " ")
    .trim()

  return text.length > maxCodeLength ? `${text.slice(0, maxCodeLength - 1)}…` : text
}

const code = (text: string): string => {
  const longestRun = Math.max(0, ...Array.from(text.matchAll(/`+/gu), (match) => match[0].length))
  const fence = "`".repeat(longestRun + 1)
  const padded = text.startsWith("`") || text.endsWith("`") || text === "" ? ` ${text} ` : text

  return `${fence}${padded}${fence}`.replaceAll("|", "\\|")
}

type Located = { readonly path: string; readonly source: string; readonly mutant: typeof Mutant.Type }

type Row = { readonly path: string; readonly line: number; readonly cells: ReadonlyArray<string> }

const reasonOf = (finding: typeof Finding.Type): string =>
  finding.gap === undefined ? finding.kind : (gapNames.get(finding.gap) ?? finding.gap)

const rowOf = (finding: typeof Finding.Type, { path, source, mutant }: Located, blobBase: string | undefined): Row => {
  const line = mutant.location.start.line
  const place = `${path}:${line}`

  return {
    path,
    line,
    cells: [
      blobBase === undefined ? place : `[${place}](${blobBase}/${path}#L${line})`,
      reasonOf(finding),
      `${code(sourceOf(source, mutant))} → ${code(mutant.replacement ?? "")}`,
      code(mutant.id)
    ]
  }
}

const tableOf = (rows: ReadonlyArray<Row>): ReadonlyArray<string> =>
  rows.length === 0
    ? ["検出できなかったミュータントはありません。"]
    : [
        `検出できなかったミュータントが${rows.length}個あります。等価なミュータントは\`pnpm exec mutator accept <キー> --reason <理由>\`で記録します。`,
        "",
        "| 場所 | 理由 | 書き換え | キー |",
        "| --- | --- | --- | --- |",
        ...rows.map(({ cells }) => `| ${cells.join(" | ")} |`)
      ]

const notesOf = (notes: ReadonlyArray<string>): ReadonlyArray<string> => (notes.length === 0 ? [] : ["", "その他の通知:", "", ...notes])

type Count = { readonly status: Status; readonly count: number }

const countsOf = (report: Report): ReadonlyArray<Count> => {
  const mutants = Object.values(report.files).flatMap((file) => file.mutants)

  return Status.literals.map((status) => ({ status, count: mutants.filter((mutant) => mutant.status === status).length }))
}

const totalOf = (counts: ReadonlyArray<Count>, kind: Kind): number =>
  counts.filter(({ status }) => statusMeanings[status].kind === kind).reduce((sum, { count }) => sum + count, 0)

const scoreOf = (counts: ReadonlyArray<Count>): string => {
  const detected = totalOf(counts, "検出")
  const undetected = totalOf(counts, "未検出")

  return detected + undetected === 0
    ? "スコアを付けるミュータントはありません。"
    : `スコアは${((detected / (detected + undetected)) * 100).toFixed(1)}%です(検出${detected}個、未検出${undetected}個)。`
}

const countTableOf = (counts: ReadonlyArray<Count>): ReadonlyArray<string> => {
  const present = counts.filter(({ count }) => count > 0)

  return present.length === 0
    ? []
    : [
        "",
        "| 状態 | 意味 | 数 |",
        "| --- | --- | --- |",
        ...present.map(
          ({ status, count }) => `| ${status} | ${statusMeanings[status].kind}: ${statusMeanings[status].meaning} | ${count} |`
        )
      ]
}

type RunStats = {
  readonly inDiff: number | undefined
  readonly total: number
  readonly executed: number
  readonly reused: number
  readonly overBudget: number
}

const diffRunLine = /^mutants: (\d+) in the diff(?:, \d+ rechecked)? \((\d+) in total; executed (\d+), reused (\d+)\)$/mu
const fullRunLine = /^mutants: (\d+) \(executed (\d+), reused (\d+)\)$/mu
const overBudgetLine = /^not run: (?:.*, )?(\d+) over the time budget/mu

export const parseRunLog = (log: string): RunStats => {
  const overBudget = Number(overBudgetLine.exec(log)?.[1] ?? 0)
  const diff = diffRunLine.exec(log)

  if (diff !== null) {
    return { inDiff: Number(diff[1]), total: Number(diff[2]), executed: Number(diff[3]), reused: Number(diff[4]), overBudget }
  }

  const full = fullRunLine.exec(log)

  if (full === null) {
    throw new Error("mutatorの出力に、ミュータントの数を書いた`mutants:`の行がありません。")
  }

  return { inDiff: undefined, total: Number(full[1]), executed: Number(full[2]), reused: Number(full[3]), overBudget }
}

const runTableOf = (run: RunStats | undefined): ReadonlyArray<string> =>
  run === undefined
    ? []
    : [
        ...(run.overBudget === 0
          ? []
          : ["", `時間の上限で、${run.overBudget}個のミュータントを実行していません。スコアに含めず、次の実行で動かします。`]),
        "",
        "| 実行の内訳 | 数 |",
        "| --- | --- |",
        ...(run.inDiff === undefined ? [] : [`| 差分の対象 | ${run.inDiff} |`]),
        `| 全体 | ${run.total} |`,
        `| 実行した | ${run.executed} |`,
        `| 前回の判定を使い回した | ${run.reused} |`,
        `| 時間の上限で実行していない | ${run.overBudget} |`
      ]

export const formatSummary = (report: Report, { blobBase, run }: { readonly blobBase?: string; readonly run?: RunStats } = {}): string => {
  const located = new Map(
    Object.entries(report.files).flatMap(([path, file]) =>
      file.mutants.map((mutant) => [mutant.id, { path, source: file.source, mutant }] as const)
    )
  )

  const found = report.findings.map((finding) => ({
    finding,
    at: finding.key === undefined ? undefined : located.get(finding.key)
  }))

  const rows = found
    .flatMap(({ finding, at }) => (at === undefined ? [] : [rowOf(finding, at, blobBase)]))
    .toSorted((a, b) => a.path.localeCompare(b.path) || a.line - b.line)

  const notes = found.flatMap(({ finding, at }) => (at === undefined ? [`- ${finding.kind}: ${finding.message}`] : []))

  const counts = countsOf(report)

  return [scoreOf(counts), ...runTableOf(run), ...countTableOf(counts), "", ...tableOf(rows), ...notesOf(notes), ""].join("\n")
}
