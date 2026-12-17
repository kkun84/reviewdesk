import { Schema } from "effect"

const Position = Schema.Struct({ line: Schema.Int, column: Schema.Int })

const Mutant = Schema.Struct({
  id: Schema.String,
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

export const formatSummary = (report: Report, { blobBase }: { readonly blobBase?: string } = {}): string => {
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

  return [...tableOf(rows), ...notesOf(notes), ""].join("\n")
}
