import { Array as Arr, Result } from "effect"
import { fail, nonEmptyString, object, oneOf, optional, parseJson, positiveInteger, type Read } from "./json-reader.ts"
import type { Manifest, ManifestCriterion } from "./manifest.ts"
import { readRegion } from "./parse-run.ts"
import { describeLines, type ChangedLines } from "./patch.ts"
import { isSafeRelativePath, normalizePath } from "./paths.ts"
import type { Level, Region } from "./review-run.ts"

interface FileLocation {
  readonly side: "after" | undefined
  readonly path: string
}

export interface FindingDraft {
  readonly criterionId: string
  readonly level: Level
  readonly message: string
  readonly location: FileLocation
  readonly region: Region
  readonly source: string
}

type FindingsResult =
  | { readonly ok: true; readonly findings: ReadonlyArray<FindingDraft> }
  | { readonly ok: false; readonly errors: ReadonlyArray<string> }

const locationOf = (manifest: Manifest, file: unknown, path: string): Read<FileLocation> =>
  Result.gen(function* () {
    const text = yield* nonEmptyString(file, `${path}.file`)
    const normalized = normalizePath(text)

    if (!isSafeRelativePath(normalized)) {
      return yield* fail(`${path}.file`, `ファイルを相対パスで書いてください(${text})`)
    }

    return { side: manifest.kind === "diff" ? "after" : undefined, path: normalized }
  })

const readFinding = (manifest: Manifest, criterion: ManifestCriterion, value: unknown, path: string): Read<FindingDraft> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const location = yield* locationOf(manifest, json["file"], path)
    yield* positiveInteger(json["startLine"], `${path}.startLine`)

    return {
      criterionId: criterion.id,
      level: (yield* optional(json["level"], (v) => oneOf(v, ["error", "warning", "note"], `${path}.level`))) ?? "warning",
      message: yield* nonEmptyString(json["message"], `${path}.message`),
      location,
      region: yield* readRegion(json, path),
      source: `${criterion.findings}: ${path}`
    }
  })

const readLine = (manifest: Manifest, criterion: ManifestCriterion, line: string, path: string): Read<FindingDraft> =>
  Result.flatMap(parseJson(line, path), (value) => readFinding(manifest, criterion, value, path))

export const parseFindings = (manifest: Manifest, criterion: ManifestCriterion, text: string): FindingsResult => {
  const lines = text.split("\n").flatMap((line, at) => (line.trim() === "" ? [] : [readLine(manifest, criterion, line, `${at + 1}行目`)]))

  const [findings, errors] = Arr.separate(lines)

  return errors.length > 0 ? { ok: false, errors } : { ok: true, findings }
}

const lastLine = (region: Region): number => {
  const end = region.endLine ?? region.startLine

  return end > region.startLine && region.endColumn === 1 ? end - 1 : end
}

export const outsideChangedLines = (changed: ChangedLines, finding: FindingDraft): ReadonlyArray<string> => {
  const { path } = finding.location
  const lines = changed.get(path)

  if (lines === undefined) {
    return [`${finding.source}: ${path}には変更された行がありません。差分のレビューでは、指摘を変更された行に付けます`]
  }

  const covered = Array.from({ length: lastLine(finding.region) - finding.region.startLine + 1 }, (_, at) => finding.region.startLine + at)
  const outside = covered.filter((line) => !lines.includes(line))

  return outside.length === 0
    ? []
    : [
        `${finding.source}: ${path}の${describeLines(outside)}行目は変更された行ではありません。${path}で変更された行は${describeLines(lines)}行目です`
      ]
}
