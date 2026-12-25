import { Array as Arr, Result } from "effect"
import { hasLineBreak, offsetsOf, type Fix } from "./fix.ts"
import {
  array,
  arrayOf,
  fail,
  nonEmptyString,
  object,
  oneOf,
  onlyKeys,
  optional,
  parseJson,
  positiveInteger,
  string,
  type JsonObject,
  type Read
} from "./json-reader.ts"
import { describeLines, describeRanges, linesOutside } from "./line-range.ts"
import { readRegion } from "./parse-run.ts"
import type { PatchedFiles } from "./patch.ts"
import { isAbsolutePath, isSafeRelativePath, normalizePath } from "./paths.ts"
import { lineSpan, type Level, type Region, type ReviewKind } from "./review-run.ts"

interface FileLocation {
  readonly side: "after" | undefined
  readonly path: string
}

interface CriterionRef {
  readonly file: string
  readonly title?: string
}

export interface FindingDraft {
  readonly ruleId?: string
  readonly level: Level
  readonly message: string
  readonly location: FileLocation
  readonly region: Region
  readonly fix?: Fix
  readonly source: string
}

export interface ParsedFindingsFile {
  readonly criterion?: CriterionRef
  readonly findings: ReadonlyArray<FindingDraft>
  readonly source: string
}

type Checked<A> = Result.Result<A, ReadonlyArray<string>>

export const FINDINGS_FILE_KEYS = {
  file: ["$schema", "criterion", "findings"],
  criterion: ["file", "title"],
  finding: ["file", "startLine", "startColumn", "endLine", "endColumn", "level", "message", "fix"],
  fix: ["description", "lines"]
}

const TITLE_LIMIT = 1024

const readCriterionFile = (text: string, path: string): Read<string> => {
  const file = normalizePath(text)

  return isAbsolutePath(file) || isSafeRelativePath(file)
    ? Result.succeed(file)
    : fail(path, `観点ファイルを、ワークスペースからの相対パスか絶対パスで書いてください(${text})`)
}

const readCriterionTitle = (value: unknown, path: string): Read<string> =>
  Result.flatMap(nonEmptyString(value, path), (text) =>
    text.length <= TITLE_LIMIT ? Result.succeed(text) : fail(path, `${TITLE_LIMIT}文字を超えています`)
  )

const readCriterionRef = (value: unknown, path: string): Read<CriterionRef> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    yield* onlyKeys(json, FINDINGS_FILE_KEYS.criterion, path)
    const file = yield* readCriterionFile(yield* nonEmptyString(json["file"], `${path}.file`), `${path}.file`)
    const title = yield* optional(json["title"], (v) => readCriterionTitle(v, `${path}.title`))

    return { file, ...(title === undefined ? {} : { title }) }
  })

const readLocation = (kind: ReviewKind, value: unknown, path: string): Read<FileLocation> =>
  Result.flatMap(nonEmptyString(value, path), (text) => {
    const file = normalizePath(text)

    return isSafeRelativePath(file)
      ? Result.succeed({ side: kind === "diff" ? "after" : undefined, path: file })
      : fail(path, `ファイルを相対パスで書いてください(${text})`)
  })

const readFixLine = (value: unknown, path: string): Read<string> =>
  Result.flatMap(string(value, path), (line) =>
    hasLineBreak(line) ? fail(path, "1つの要素に改行を含められません。1行を1つの要素として書いてください") : Result.succeed(line)
  )

const readFix = (value: unknown, path: string): Read<Fix> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    yield* onlyKeys(json, FINDINGS_FILE_KEYS.fix, path)

    return {
      description: yield* nonEmptyString(json["description"], `${path}.description`),
      lines: yield* arrayOf(json["lines"], `${path}.lines`, readFixLine)
    }
  })

const readFinding = (kind: ReviewKind, value: unknown, path: string): Read<FindingDraft> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    yield* onlyKeys(json, FINDINGS_FILE_KEYS.finding, path)
    const location = yield* readLocation(kind, json["file"], `${path}.file`)
    yield* positiveInteger(json["startLine"], `${path}.startLine`)
    const fix = yield* optional(json["fix"], (v) => readFix(v, `${path}.fix`))

    return {
      level: (yield* optional(json["level"], (v) => oneOf(v, ["error", "warning", "note"], `${path}.level`))) ?? "warning",
      message: yield* nonEmptyString(json["message"], `${path}.message`),
      location,
      region: yield* readRegion(json, path),
      ...(fix === undefined ? {} : { fix }),
      source: path
    }
  })

interface Envelope {
  readonly criterion: CriterionRef | undefined
  readonly items: ReadonlyArray<unknown>
}

const readEnvelope = (json: JsonObject, sourceFile: string): Read<Envelope> =>
  Result.gen(function* () {
    yield* onlyKeys(json, FINDINGS_FILE_KEYS.file, sourceFile)
    const criterion = yield* optional(json["criterion"], (v) => readCriterionRef(v, `${sourceFile}: criterion`))
    const items = yield* array(json["findings"], `${sourceFile}: findings`)

    return { criterion, items }
  })

export const parseFindingsFile = (text: string, sourceFile: string, kind: ReviewKind): Checked<ParsedFindingsFile> => {
  const envelope = Result.flatMap(
    Result.flatMap(parseJson(text, sourceFile), (json) => object(json, sourceFile)),
    (json) => readEnvelope(json, sourceFile)
  )

  if (Result.isFailure(envelope)) return Result.fail([envelope.failure])

  const { criterion, items } = envelope.success

  const [findings, errors] = Arr.separate(items.map((item, at) => readFinding(kind, item, `${sourceFile}: findings[${at}]`)))

  return errors.length > 0
    ? Result.fail(errors)
    : Result.succeed({ ...(criterion === undefined ? {} : { criterion }), findings, source: sourceFile })
}

export interface CriterionInput extends CriterionRef {
  readonly completed: boolean
}

type CombinedFindings =
  | { readonly kind: "unruled"; readonly findings: ReadonlyArray<FindingDraft> }
  | {
      readonly kind: "ruled"
      readonly criteria: ReadonlyArray<CriterionInput>
      readonly findings: ReadonlyArray<FindingDraft>
    }

interface SourcedCriterion {
  readonly criterion: CriterionInput
  readonly source: string
}

const UNFINISHED_OPTION = "--unfinished-criterion"

const finishedCriterion = ({ criterion, source }: ParsedFindingsFile): Read<SourcedCriterion> =>
  criterion === undefined
    ? fail(source, "観点のあるレビューでは、全ての指摘ファイルにcriterionを書いてください")
    : Result.succeed({ criterion: { ...criterion, completed: true }, source: `${source}: criterion.file` })

const unfinishedCriterion = (text: string): Read<SourcedCriterion> =>
  Result.map(readCriterionFile(text, UNFINISHED_OPTION), (file) => ({
    criterion: { file, completed: false },
    source: UNFINISHED_OPTION
  }))

const repeatedCriteria = (criteria: ReadonlyArray<SourcedCriterion>): ReadonlyArray<string> => {
  const files = criteria.map(({ criterion }) => criterion.file)

  return files.flatMap((file, at) => (files.indexOf(file) === at ? [] : [`${criteria[at]?.source}: 観点ファイルが重複しています(${file})`]))
}

const findingsOf = ({ criterion, findings }: ParsedFindingsFile): ReadonlyArray<FindingDraft> =>
  criterion === undefined ? findings : findings.map((finding) => ({ ...finding, ruleId: criterion.file }))

const ruledFindings = (files: ReadonlyArray<ParsedFindingsFile>, unfinished: ReadonlyArray<string>): Checked<CombinedFindings> => {
  const [sourced, unreadable] = Arr.separate([
    ...files.map((file) => finishedCriterion(file)),
    ...unfinished.map((text) => unfinishedCriterion(text))
  ])

  const errors = [...unreadable, ...repeatedCriteria(sourced)]

  return errors.length > 0
    ? Result.fail(errors)
    : Result.succeed({
        kind: "ruled",
        criteria: sourced.map(({ criterion }) => criterion),
        findings: files.flatMap((file) => findingsOf(file))
      })
}

export const combineFindings = (files: ReadonlyArray<ParsedFindingsFile>, unfinished: ReadonlyArray<string>): Checked<CombinedFindings> => {
  if (unfinished.length > 0 || files.some((file) => file.criterion !== undefined)) return ruledFindings(files, unfinished)

  return files.length > 1
    ? Result.fail(["--findings: 観点を使わないレビューでは、指摘ファイルを1つにまとめてください"])
    : Result.succeed({ kind: "unruled", findings: files.flatMap((file) => file.findings) })
}

export const outsideChangedLines = (files: PatchedFiles, finding: FindingDraft): ReadonlyArray<string> => {
  const { path } = finding.location
  const lines = files.get(path)?.added

  if (lines === undefined) {
    return [`${finding.source}: ${path}には変更された行がありません。差分のレビューでは、指摘を変更された行に付けます`]
  }

  const outside = linesOutside(lineSpan(finding.region), lines)

  return outside.length === 0
    ? []
    : [
        `${finding.source}: ${path}の${describeRanges(outside)}行目は変更された行ではありません。${path}で変更された行は${describeLines(lines)}行目です`
      ]
}

export const outsideSnapshot = (finding: FindingDraft, contents: string): ReadonlyArray<string> =>
  offsetsOf(contents, finding.region) === undefined
    ? [
        `${finding.source}: ${finding.location.path}に指摘の位置(${describeRanges([lineSpan(finding.region)])}行目)がありません。行と列は、ファイルの行数と各行の長さの範囲内に収めてください`
      ]
    : []
