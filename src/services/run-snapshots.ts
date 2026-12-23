import { Effect, Result } from "effect"
import { planArtifacts, type ArtifactNeed, type ArtifactPlan, type LoadedArtifact, type Subject } from "../core/assemble.ts"
import { outsideChangedLines, outsideSnapshot, type FindingDraft } from "../core/findings.ts"
import { filesOfSide, STATE_NAMES, type ResolvedSubject } from "./run-subject.ts"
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

export const takeSnapshots = Effect.fn("takeSnapshots")(function* (
  { subject, changedLines }: ResolvedSubject,
  findings: ReadonlyArray<FindingDraft>
) {
  const unchanged = changedLines === undefined ? [] : findings.flatMap((finding) => outsideChangedLines(changedLines, finding))

  if (unchanged.length > 0) return Result.fail(unchanged)

  const plan = planArtifacts(subject, findings)
  const reads = yield* Effect.forEach(plan.needs, (need) => loadArtifact(subject, need))
  const unreadable = reads.flatMap((read) => (Result.isFailure(read) ? read.failure : []))

  if (unreadable.length > 0) return Result.fail(unreadable)

  const loaded = reads.flatMap((read) => (Result.isSuccess(read) ? [read.success] : []))
  const outside = findings.flatMap((finding, at) => outsideSnapshot(finding, loaded[plan.findingAt[at] ?? 0]?.contents ?? ""))

  return outside.length > 0 ? Result.fail(outside) : Result.succeed<Snapshots>({ plan, loaded })
})
