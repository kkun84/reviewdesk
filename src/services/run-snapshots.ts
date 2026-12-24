import { Effect, Result } from "effect"
import { planArtifacts, type ArtifactNeed, type ArtifactPlan, type LoadedArtifact, type Subject } from "../core/assemble.ts"
import { outsideChangedLines, outsideSnapshot, type FindingDraft } from "../core/findings.ts"
import { differingLine } from "../core/patch.ts"
import { filesOfSide, STATE_NAMES, type Patch, type ResolvedSubject } from "./run-subject.ts"
import { readFileText, type FileText } from "./run-text.ts"

interface Snapshots {
  readonly plan: ArtifactPlan
  readonly loaded: ReadonlyArray<LoadedArtifact>
}

const snapshotProblem = (file: Exclude<FileText, { readonly kind: "text" }>, { location, file: path }: ArtifactNeed): string => {
  const where = `${location.side === undefined ? "ワークスペース" : STATE_NAMES[location.side]}の${location.path}`

  if (file.kind === "missing") return `${where}がありません(${path})`

  if (file.kind === "binary") return `${where}はバイナリなので、スナップショットを取れません`

  return file.kind === "undecodable" ? `${where}に${file.detail}` : `${where}をファイルとして読み込めません(${path}): ${file.detail}`
}

const loadArtifact = Effect.fn("loadArtifact")(function* (subject: Subject, need: ArtifactNeed) {
  const file = yield* readFileText(yield* filesOfSide(subject, need.location.side), need.file)

  return file.kind === "text"
    ? Result.succeed<LoadedArtifact>({ ...need, contents: file.text })
    : Result.fail(need.sources.map((source) => `${source}: ${snapshotProblem(file, need)}`))
})

const staleLines = ({ diffFile, files }: Patch, loaded: ReadonlyArray<LoadedArtifact>): ReadonlyArray<string> =>
  loaded.flatMap(({ location, file, contents }) => {
    const patched = location.side === "after" ? files.get(location.path) : undefined
    const line = patched === undefined ? undefined : differingLine(patched.lines, contents)

    return line === undefined
      ? []
      : [
          `${diffFile}: ${location.path}の${line}行目が、${STATE_NAMES.after}のファイル(${file})と違います。差分を作った後にファイルが変わったなら、差分を作り直し、指摘の行を確かめ直してください。作り直しても違うファイルには、指摘を付けられません`
        ]
  })

export const takeSnapshots = Effect.fn("takeSnapshots")(function* (
  { subject, patch }: ResolvedSubject,
  findings: ReadonlyArray<FindingDraft>
) {
  const unchanged = patch === undefined ? [] : findings.flatMap((finding) => outsideChangedLines(patch.files, finding))

  if (unchanged.length > 0) return Result.fail(unchanged)

  const plan = planArtifacts(subject, findings)
  const reads = yield* Effect.forEach(plan.needs, (need) => loadArtifact(subject, need))
  const unreadable = reads.flatMap((read) => (Result.isFailure(read) ? read.failure : []))

  if (unreadable.length > 0) return Result.fail(unreadable)

  const loaded = reads.flatMap((read) => (Result.isSuccess(read) ? [read.success] : []))
  const stale = patch === undefined ? [] : staleLines(patch, loaded)

  if (stale.length > 0) return Result.fail(stale)

  const outside = findings.flatMap((finding, at) => outsideSnapshot(finding, loaded[plan.findingAt[at] ?? 0]?.contents ?? ""))

  return outside.length > 0 ? Result.fail(outside) : Result.succeed<Snapshots>({ plan, loaded })
})
