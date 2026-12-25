import { Array as Arr, Effect, Result } from "effect"
import { neededFiles, withDocuments, type FileNeed, type LoadedFile, type Subject } from "../core/assemble.ts"
import { outsideChangedLines, outsideSnapshot, type FindingDraft } from "../core/findings.ts"
import { differingLine } from "../core/patch.ts"
import { filesOfSide, STATE_NAMES, type Patch, type ResolvedSubject } from "./run-subject.ts"
import { readFileText, type FileText } from "./run-text.ts"

const snapshotProblem = (file: Exclude<FileText, { readonly kind: "text" }>, { location, file: path }: FileNeed): string => {
  const where = `${location.side === undefined ? "ワークスペース" : STATE_NAMES[location.side]}の${location.path}`

  if (file.kind === "missing") return `${where}がありません(${path})`

  if (file.kind === "binary") return `${where}はバイナリなので、スナップショットを取れません`

  return file.kind === "undecodable" ? `${where}に${file.detail}` : `${where}をファイルとして読み込めません(${path}): ${file.detail}`
}

const loadFile = Effect.fn("loadFile")(function* (subject: Subject, need: FileNeed) {
  const file = yield* readFileText(yield* filesOfSide(subject, need.location.side), need.file)

  return file.kind === "text"
    ? Result.succeed<LoadedFile>({ ...need, contents: file.text })
    : Result.fail(need.sources.map((source) => `${source}: ${snapshotProblem(file, need)}`))
})

const staleLines = ({ diffFile, files }: Patch, loaded: ReadonlyArray<LoadedFile>): ReadonlyArray<string> =>
  loaded.flatMap(({ location, file, contents }) => {
    const patched = location.side === "after" ? files.get(location.path) : undefined
    const line = patched === undefined ? undefined : differingLine(patched.lines, contents)

    return line === undefined
      ? []
      : [
          `${diffFile}: ${location.path}の${line}行目が、${STATE_NAMES.after}のファイル(${file})と違います。差分を作った後にファイルが変わったなら、差分を作り直し、指摘の行を確かめ直してください。作り直しても違うファイルには、指摘を付けられません`
        ]
  })

export const takeSnapshots = Effect.fn("takeSnapshots")(function* (resolved: ResolvedSubject, findings: ReadonlyArray<FindingDraft>) {
  const { subject } = resolved
  const unchanged = resolved.kind === "paths" ? [] : findings.flatMap((finding) => outsideChangedLines(resolved.patch.files, finding))

  if (unchanged.length > 0) return Result.fail(unchanged)

  const [loaded, unreadable] = Arr.separate(yield* Effect.forEach(neededFiles(subject, findings), (need) => loadFile(subject, need)))

  if (unreadable.length > 0) return Result.fail(unreadable.flat())

  const stale = resolved.kind === "paths" ? [] : staleLines(resolved.patch, loaded)

  if (stale.length > 0) return Result.fail(stale)

  return Result.flatMap(withDocuments(subject, findings, loaded), (documented) => {
    const outside = documented.findings.flatMap((finding) => outsideSnapshot(finding, finding.document.current.contents))

    return outside.length > 0 ? Result.fail(outside) : Result.succeed(documented)
  })
})
