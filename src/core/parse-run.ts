import { Result } from "effect"
import {
  array,
  arrayOf,
  boolean,
  fail,
  index,
  isObject,
  nonEmptyString,
  object,
  oneOf,
  optional,
  parseJson,
  positiveInteger,
  string,
  utcDateTime,
  type JsonObject,
  type Read
} from "./json-reader.ts"
import { readRevision as readRevisionFields } from "./diff-spec.ts"
import {
  actionOfState,
  AUTHOR_KINDS,
  createReply,
  FINDING_STATES,
  responseErrorMessage,
  type Reply,
  type ReplyValidationError
} from "./finding-response.ts"
import { linesOfReplacement, type Fix } from "./fix.ts"
import { fencedText } from "./markdown.ts"
import { isSafeRelativePath, isWorkspacePath } from "./paths.ts"
import {
  CRITERIA_BASE,
  diffPair,
  lineSpan,
  notPlannedReason,
  SOURCE_ROOT,
  sortChanges,
  STATE_BASES,
  type Artifact,
  type Criterion,
  type DiffChange,
  type DiffInfo,
  type DiffPair,
  type DiffSide,
  type DiffState,
  type Finding,
  type Region,
  type ReviewRun,
  type Revision,
  type Target
} from "./review-run.ts"

type ParseResult = { readonly ok: true; readonly run: ReviewRun } | { readonly ok: false; readonly reason: string }

const RUN = "runs[0]"
const CHANGE_ROLES = ["added", "modified", "renamed"] as const

type ChangeRole = (typeof CHANGE_ROLES)[number]

const decodeSegment = (segment: string): string | undefined =>
  Result.getOrUndefined(Result.try({ try: () => decodeURIComponent(segment), catch: (error) => error }))

const uriToPath = (uri: string, path: string): Read<string> => {
  if (uri === "./") return Result.succeed("")

  if (!uri.includes("%")) return Result.succeed(uri)

  const segments = uri.split("/").map((segment) => decodeSegment(segment))

  return segments.every((segment) => segment !== undefined)
    ? Result.succeed(segments.join("/"))
    : fail(path, `パーセントエンコードを戻せません(${uri})`)
}

export const readRegion = (value: unknown, path: string): Read<Region> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const startLine = yield* positiveInteger(json["startLine"], `${path}.startLine`)
    const startColumn = yield* optional(json["startColumn"], (v) => positiveInteger(v, `${path}.startColumn`))
    const endLine = yield* optional(json["endLine"], (v) => positiveInteger(v, `${path}.endLine`))
    const endColumn = yield* optional(json["endColumn"], (v) => positiveInteger(v, `${path}.endColumn`))
    const lastLine = endLine ?? startLine

    if (lastLine < startLine) {
      return yield* fail(path, "終了行が開始行より前です")
    }

    if (lastLine === startLine && startColumn !== undefined && endColumn !== undefined && endColumn < startColumn) {
      return yield* fail(path, "終了列が開始列より前です")
    }

    return {
      startLine,
      ...(startColumn === undefined ? {} : { startColumn }),
      ...(endLine === undefined ? {} : { endLine }),
      ...(endColumn === undefined ? {} : { endColumn })
    }
  })

const PLACEHOLDER = /\{\{|\}\}|\{(\d+)\}/gu

const readMessage = (value: unknown, path: string, format: "text" | "markdown" = "text"): Read<string> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const text = yield* string(json[format], `${path}.${format}`)
    const values = (yield* optional(json["arguments"], (v) => arrayOf(v, `${path}.arguments`, string))) ?? []

    if (!text.includes("{") && !text.includes("}")) return text

    const missing = [...text.matchAll(PLACEHOLDER)].find(([, at]) => at !== undefined && Number(at) >= values.length)

    if (missing !== undefined) {
      return yield* fail(`${path}.arguments`, `${missing[0]}に当てる要素がありません`)
    }

    return text.replaceAll(PLACEHOLDER, (match, at: string | undefined) =>
      at === undefined ? match.slice(1) : (values[Number(at)] ?? match)
    )
  })

const readBody = (value: unknown, path: string): Read<string> =>
  Result.flatMap(readMessage(value, path, "markdown"), (markdown) => {
    const body = fencedText(markdown, "markdown")

    return body === undefined
      ? fail(`${path}.markdown`, "観点ファイルの本文を、言語名markdownのコードブロックに入れていません")
      : Result.succeed(body)
  })

const readRule = (value: unknown, path: string): Read<Omit<Criterion, "completed">> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const id = yield* nonEmptyString(json["id"], `${path}.id`)

    if (!isSafeRelativePath(id)) {
      return yield* fail(`${path}.id`, `観点フォルダの中を指す相対パスではありません(${id})`)
    }

    const helpUri = yield* optional(json["helpUri"], (uri) => string(uri, `${path}.helpUri`))

    return {
      id,
      shortDescription: yield* readMessage(json["shortDescription"], `${path}.shortDescription`),
      document: {
        fullDescription: yield* readMessage(json["fullDescription"], `${path}.fullDescription`),
        ...(helpUri === undefined ? {} : { helpUri }),
        body: yield* readBody(json["help"], `${path}.help`)
      }
    }
  })

const unfinishedRule = (value: unknown, path: string): Read<string> =>
  Result.gen(function* () {
    const rule = yield* object((yield* object(value, path))["associatedRule"], `${path}.associatedRule`)

    return yield* nonEmptyString(rule["id"], `${path}.associatedRule.id`)
  })

const readCriteria = (driver: JsonObject, invocation: JsonObject): Read<ReadonlyArray<Criterion>> =>
  Result.gen(function* () {
    const rules = yield* arrayOf(driver["rules"], `${RUN}.tool.driver.rules`, readRule)
    const notifications = `${RUN}.invocations[0].toolExecutionNotifications`
    const unfinished = new Set(yield* arrayOf(invocation["toolExecutionNotifications"], notifications, unfinishedRule))

    return rules.map(({ id, shortDescription, document }) => ({ id, shortDescription, completed: !unfinished.has(id), document }))
  })

interface Previous {
  readonly path: string
  readonly index: number | undefined
}

interface Entry {
  readonly path: string
  readonly side: DiffSide | undefined
  readonly roles: ReadonlyArray<string>
  readonly contents: string | undefined
  readonly previous: Previous | undefined
}

const sideOf = (base: string, diff: boolean): DiffSide | undefined | null => {
  if (!diff) return base === SOURCE_ROOT ? undefined : null

  return base === STATE_BASES.before ? "before" : base === STATE_BASES.after ? "after" : null
}

const readPreviousLocation = (value: unknown, path: string): Read<Previous> =>
  Result.gen(function* () {
    const location = yield* object(value, path)
    const base = yield* string(location["uriBaseId"], `${path}.uriBaseId`)

    if (base !== STATE_BASES.before) {
      return yield* fail(`${path}.uriBaseId`, `${STATE_BASES.before}ではありません(${base})`)
    }

    const file = yield* uriToPath(yield* nonEmptyString(location["uri"], `${path}.uri`), `${path}.uri`)

    if (!isSafeRelativePath(file)) {
      return yield* fail(`${path}.uri`, `${base}の中を指す相対パスではありません(${file})`)
    }

    return { path: file, index: yield* optional(location["index"], (v) => index(v, `${path}.index`)) }
  })

const readPrevious = (json: JsonObject, path: string): Read<Previous | undefined> => {
  const props = isObject(json["properties"]) ? json["properties"]["reviewRun"] : undefined
  const previous = isObject(props) ? props["previous"] : undefined

  return optional(previous, (value) => readPreviousLocation(value, `${path}.properties.reviewRun.previous`))
}

const readRoles = (value: unknown, path: string): Read<ReadonlyArray<string>> =>
  value === undefined ? Result.succeed([]) : arrayOf(value, path, string)

const readEntryLocation = (
  json: JsonObject,
  path: string,
  diff: boolean
): Read<{ readonly file: string; readonly base: string; readonly side: DiffSide | undefined }> => {
  const location = object(json["location"], `${path}.location`)

  if (Result.isFailure(location)) return Result.fail(location.failure)

  const base = string(location.success["uriBaseId"], `${path}.location.uriBaseId`)

  if (Result.isFailure(base)) return Result.fail(base.failure)

  const side = sideOf(base.success, diff)

  if (side === null) {
    const expected = diff ? `${STATE_BASES.before}か${STATE_BASES.after}` : SOURCE_ROOT

    return fail(`${path}.location.uriBaseId`, `${expected}ではありません(${base.success})`)
  }

  const uriPath = `${path}.location.uri`
  const rawUri = nonEmptyString(location.success["uri"], uriPath)

  if (Result.isFailure(rawUri)) return Result.fail(rawUri.failure)

  const file = uriToPath(rawUri.success, uriPath)

  return Result.isFailure(file) ? Result.fail(file.failure) : Result.succeed({ file: file.success, base: base.success, side })
}

const readEntryContents = (raw: unknown, path: string): Read<string | null> => {
  if (raw === undefined) return Result.succeed(null)

  const contents = object(raw, `${path}.contents`)

  return Result.isFailure(contents) ? Result.fail(contents.failure) : string(contents.success["text"], `${path}.contents.text`)
}

const readEntry = (value: unknown, path: string, diff: boolean): Read<Entry> => {
  const json = object(value, path)

  if (Result.isFailure(json)) return Result.fail(json.failure)

  const located = readEntryLocation(json.success, path, diff)

  if (Result.isFailure(located)) return Result.fail(located.failure)

  const text = readEntryContents(json.success["contents"], path)

  if (Result.isFailure(text)) return Result.fail(text.failure)

  const { file, base, side } = located.success

  if (text.success === null ? !isWorkspacePath(file) : !isSafeRelativePath(file)) {
    return fail(`${path}.location.uri`, `${base}の中を指す相対パスではありません(${file})`)
  }

  const roles = readRoles(json.success["roles"], `${path}.roles`)

  if (Result.isFailure(roles)) return Result.fail(roles.failure)

  const previous = readPrevious(json.success, path)

  if (Result.isFailure(previous)) return Result.fail(previous.failure)

  return Result.succeed({
    path: file,
    side,
    roles: roles.success,
    contents: text.success ?? undefined,
    previous: previous.success
  })
}

interface Snapshot {
  readonly index: number
  readonly contents: string
}

interface Artifacts {
  readonly entries: ReadonlyArray<Entry>
  readonly artifacts: ReadonlyArray<Artifact>
  readonly internal: ReadonlyArray<Snapshot | undefined>
}

const readArtifacts = (value: unknown, diff: boolean): Read<Artifacts> =>
  Result.map(
    arrayOf(value, `${RUN}.artifacts`, (entry, path) => readEntry(entry, path, diff)),
    (entries) => {
      const artifacts: Array<Artifact> = []

      const internal = entries.map(({ side, path, contents }): Snapshot | undefined =>
        contents === undefined ? undefined : { index: artifacts.push({ side, path, contents }) - 1, contents }
      )

      return { entries, artifacts, internal }
    }
  )

const snapshotAt = (artifacts: Artifacts, value: unknown, path: string): Read<Snapshot> =>
  Result.flatMap(index(value, path), (at) => {
    const internal = artifacts.internal[at]

    if (at >= artifacts.entries.length) return fail(path, "artifactsの範囲の外です")

    return internal === undefined ? fail(path, `artifacts[${at}]にcontents.textがありません`) : Result.succeed(internal)
  })

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u

const readGuid = (value: unknown, path: string): Read<string> =>
  Result.flatMap(string(value, path), (text) =>
    GUID.test(text) ? Result.succeed(text) : fail(path, "小文字の16進数のUUID(8-4-4-4-12の形)ではありません")
  )

const REPLY_FIELDS = {
  InvalidTime: "timeUtc",
  EmptyAuthor: "author.name",
  AgentCannotDismiss: "state",
  EmptyText: "message.text"
} as const satisfies Readonly<Record<ReplyValidationError["kind"], string>>

const readReply = (value: unknown, path: string): Read<Reply> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const author = yield* object(json["author"], `${path}.author`)
    const state = yield* optional(json["state"], (v) => oneOf(v, FINDING_STATES, `${path}.state`))

    const input = {
      time: yield* string(json["timeUtc"], `${path}.timeUtc`),
      author: {
        name: yield* string(author["name"], `${path}.author.name`),
        kind: yield* oneOf(author["kind"], AUTHOR_KINDS, `${path}.author.kind`)
      },
      action: actionOfState(state),
      text: yield* string((yield* object(json["message"], `${path}.message`))["text"], `${path}.message.text`)
    }

    return yield* Result.mapError(createReply(input), (error) => `${path}.${REPLY_FIELDS[error.kind]}: ${responseErrorMessage(error)}`)
  })

const readReplies = (json: JsonObject, path: string): Read<ReadonlyArray<Reply>> => {
  const props = isObject(json["properties"]) ? json["properties"]["reviewRun"] : undefined
  const replies = isObject(props) ? props["replies"] : undefined

  return Result.map(
    optional(replies, (value) => arrayOf(value, `${path}.properties.reviewRun.replies`, readReply)),
    (read) => read ?? []
  )
}

const readSuppression = (value: unknown, path: string): Read<string> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    yield* oneOf(json["kind"], ["external"], `${path}.kind`)
    yield* oneOf(json["status"], ["accepted"], `${path}.status`)

    return yield* string(json["justification"], `${path}.justification`)
  })

const checkSuppressions = (json: JsonObject, path: string, reason: string | undefined): Read<void> =>
  Result.flatMap(arrayOf(json["suppressions"], `${path}.suppressions`, readSuppression), (suppressions) => {
    if (reason === undefined) {
      return suppressions.length === 0 ? Result.void : fail(`${path}.suppressions`, "予定なしとしてクローズしていない指摘に抑制があります")
    }

    return suppressions.length === 1 && suppressions[0] === reason
      ? Result.void
      : fail(`${path}.suppressions`, "最後に予定なしとしてクローズした返信の理由と一致する抑制要素が1件ではありません")
  })

const single = (value: unknown, path: string): Read<unknown> =>
  Result.flatMap(array(value, path), (items) => (items.length === 1 ? Result.succeed(items[0]) : fail(path, "要素が1つではありません")))

interface FixTarget {
  readonly artifactIndex: number
  readonly contents: string
  readonly region: Region
}

const readFix = (value: unknown, path: string, artifacts: Artifacts, target: FixTarget): Read<Fix> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const changePath = `${path}.artifactChanges[0]`
    const change = yield* object(yield* single(json["artifactChanges"], `${path}.artifactChanges`), changePath)
    const location = yield* object(change["artifactLocation"], `${changePath}.artifactLocation`)
    const { index: at } = yield* snapshotAt(artifacts, location["index"], `${changePath}.artifactLocation.index`)

    if (at !== target.artifactIndex) {
      return yield* fail(`${changePath}.artifactLocation.index`, "指摘のファイルではありません")
    }

    const replacementPath = `${changePath}.replacements[0]`
    const replacement = yield* object(yield* single(change["replacements"], `${changePath}.replacements`), replacementPath)
    const inserted = yield* object(replacement["insertedContent"], `${replacementPath}.insertedContent`)

    const lines = linesOfReplacement(target.contents, lineSpan(target.region), {
      deletedRegion: yield* readRegion(replacement["deletedRegion"], `${replacementPath}.deletedRegion`),
      insertedContent: yield* string(inserted["text"], `${replacementPath}.insertedContent.text`)
    })

    if (lines === undefined) {
      return yield* fail(replacementPath, "指摘の行を置き換える形ではありません")
    }

    return { description: yield* readMessage(json["description"], `${path}.description`), lines }
  })

const readFixes = (json: JsonObject, path: string, artifacts: Artifacts, target: FixTarget): Read<{ readonly fix?: Fix }> =>
  Result.gen(function* () {
    const fixes = yield* optional(json["fixes"], (v) => array(v, `${path}.fixes`))

    if (fixes === undefined || fixes.length === 0) return {}

    if (fixes.length > 1) {
      return yield* fail(`${path}.fixes`, "修正案が2つ以上あります")
    }

    return { fix: yield* readFix(fixes[0], `${path}.fixes[0]`, artifacts, target) }
  })

const readFinding = (value: unknown, path: string, artifacts: Artifacts, criterionIds: ReadonlySet<string>): Read<Finding> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const criterionId = yield* nonEmptyString(json["ruleId"], `${path}.ruleId`)

    if (!criterionIds.has(criterionId)) {
      return yield* fail(`${path}.ruleId`, `tool.driver.rulesにありません(${criterionId})`)
    }

    const locationPath = `${path}.locations[0]`
    const location = yield* object((yield* array(json["locations"], `${path}.locations`))[0], locationPath)
    const physical = yield* object(location["physicalLocation"], `${locationPath}.physicalLocation`)
    const artifactLocation = yield* object(physical["artifactLocation"], `${locationPath}.physicalLocation.artifactLocation`)

    const { index: artifactIndex, contents } = yield* snapshotAt(
      artifacts,
      artifactLocation["index"],
      `${locationPath}.physicalLocation.artifactLocation.index`
    )

    const region = yield* readRegion(physical["region"], `${locationPath}.physicalLocation.region`)

    const finding = {
      guid: yield* readGuid(json["guid"], `${path}.guid`),
      criterionId,
      level: yield* oneOf(json["level"], ["error", "warning", "note"], `${path}.level`),
      message: yield* readMessage(json["message"], `${path}.message`),
      artifactIndex,
      region,
      ...(yield* readFixes(json, path, artifacts, { artifactIndex, contents, region })),
      replies: yield* readReplies(json, path)
    }

    yield* checkSuppressions(json, path, notPlannedReason(finding))

    return finding
  })

const readLabel = (json: JsonObject, path: string): Read<{ readonly label?: string }> =>
  Result.gen(function* () {
    const description = yield* optional(json["description"], (v) => object(v, `${path}.description`))

    return description === undefined ? {} : { label: yield* string(description["text"], `${path}.description.text`) }
  })

const readFolder = (uri: string, path: string): Read<string> =>
  Result.flatMap(uriToPath(uri === "./" ? uri : uri.replace(/\/$/u, ""), path), (folder) =>
    isWorkspacePath(folder) ? Result.succeed(folder) : fail(path, `ワークスペースの中のフォルダを指す相対パスではありません(${folder})`)
  )

const readState = (bases: JsonObject, name: string): Read<{ readonly label?: string; readonly workingTree?: string }> =>
  Result.gen(function* () {
    const path = `${RUN}.originalUriBaseIds.${name}`
    const json = yield* object(bases[name], path)
    const label = yield* readLabel(json, path)
    const uri = yield* optional(json["uri"], (v) => nonEmptyString(v, `${path}.uri`))

    return uri === undefined ? label : { ...label, workingTree: yield* readFolder(uri, `${path}.uri`) }
  })

const readCriteriaFolder = (bases: JsonObject): Read<string> =>
  Result.gen(function* () {
    const path = `${RUN}.originalUriBaseIds.${CRITERIA_BASE}`
    const json = yield* object(bases[CRITERIA_BASE], path)

    return yield* readFolder(yield* nonEmptyString(json["uri"], `${path}.uri`), `${path}.uri`)
  })

const statusOf = (role: ChangeRole, previous: Previous | undefined) =>
  role === "added" ? (previous === undefined ? "added" : "copied") : role

const readPair = (artifacts: Artifacts, entry: Entry, at: number): Read<ReadonlyArray<DiffPair>> =>
  Result.gen(function* () {
    const after = artifacts.internal[at]
    const role = CHANGE_ROLES.find((candidate) => entry.roles.includes(candidate))

    if (after === undefined || role === undefined) {
      return []
    }

    const previousPath = `${RUN}.artifacts[${at}].properties.reviewRun.previous`
    const before = entry.previous === undefined ? null : (yield* snapshotAt(artifacts, entry.previous.index, `${previousPath}.index`)).index
    const pair = diffPair(statusOf(role, entry.previous), before, after.index)

    return pair === undefined ? yield* fail(previousPath, `${role}ですが、変更前のファイルの情報がありません`) : [pair]
  })

const readChange = (entry: Entry, at: number): Read<ReadonlyArray<DiffChange>> => {
  if (!entry.roles.includes("analysisTarget")) return Result.succeed([])

  if (entry.side === "before") {
    return entry.roles.includes("deleted")
      ? Result.succeed([{ status: "deleted", before: entry.path, after: null }])
      : fail(`${RUN}.artifacts[${at}].roles`, "変更前のファイルですが、deletedがありません")
  }

  const role = CHANGE_ROLES.find((candidate) => entry.roles.includes(candidate))

  if (role === undefined) {
    return fail(`${RUN}.artifacts[${at}].roles`, "変更の種類がありません")
  }

  const change = diffPair(statusOf(role, entry.previous), entry.previous?.path ?? null, entry.path)

  return change === undefined
    ? fail(`${RUN}.artifacts[${at}].properties.reviewRun.previous`, `${role}ですが、変更前のファイルの情報がありません`)
    : Result.succeed([change])
}

const readRevision = (value: unknown, path: string): Read<Revision> =>
  Result.flatMap(object(value, path), (json) => readRevisionFields(json, path))

const readAfter = (bases: JsonObject, run: JsonObject): Read<DiffState> =>
  Result.gen(function* () {
    const { workingTree, ...label } = yield* readState(bases, STATE_BASES.after)

    if (workingTree !== undefined) {
      return { ...label, workingTree }
    }

    const provenance = yield* array(run["versionControlProvenance"], `${RUN}.versionControlProvenance`)

    return { ...label, revision: yield* readRevision(provenance[0], `${RUN}.versionControlProvenance[0]`) }
  })

const readDiff = (run: JsonObject, bases: JsonObject, artifacts: Artifacts): Read<DiffInfo> =>
  Result.gen(function* () {
    const pairs = yield* Result.all(artifacts.entries.map((entry, at) => readPair(artifacts, entry, at)))
    const changes = yield* Result.all(artifacts.entries.map((entry, at) => readChange(entry, at)))
    const reviewRun = yield* object((yield* object(run["properties"], `${RUN}.properties`))["reviewRun"], `${RUN}.properties.reviewRun`)
    const { label } = yield* readState(bases, STATE_BASES.before)
    const revision = yield* readRevision(reviewRun["baseRevision"], `${RUN}.properties.reviewRun.baseRevision`)

    return {
      before: label === undefined ? { revision } : { label, revision },
      after: yield* readAfter(bases, run),
      changes: sortChanges(changes.flat()),
      pairs: pairs.flat()
    }
  })

const hasAncestor = (path: string, paths: ReadonlySet<string>): boolean => {
  if (path === "") return false

  if (paths.has("")) return true

  for (let slash = path.indexOf("/"); slash !== -1; slash = path.indexOf("/", slash + 1)) {
    if (paths.has(path.slice(0, slash))) return true
  }

  return false
}

const readTargets = (artifacts: Artifacts): ReadonlyArray<Target> => {
  const scanned = artifacts.entries.filter((entry) => entry.roles.includes("analysisTarget"))
  const paths = new Set(scanned.map((entry) => entry.path))

  return scanned
    .filter((entry) => !hasAncestor(entry.path, paths))
    .map((entry) => ({ path: entry.path, directory: entry.roles.includes("directory") }))
    .toSorted((left, right) => (left.path < right.path ? -1 : 1))
}

const readFiles = (artifacts: Artifacts): ReadonlyArray<string> =>
  [
    ...new Set(
      artifacts.entries
        .filter((entry) => entry.roles.includes("analysisTarget") && !entry.roles.includes("directory"))
        .map((entry) => entry.path)
    )
  ].toSorted()

export const readRun = (log: JsonObject): Read<ReviewRun> =>
  Result.gen(function* () {
    const run = yield* object((yield* array(log["runs"], "runs"))[0], RUN)
    const driver = yield* object((yield* object(run["tool"], `${RUN}.tool`))["driver"], `${RUN}.tool.driver`)
    const invocation = yield* object((yield* array(run["invocations"], `${RUN}.invocations`))[0], `${RUN}.invocations[0]`)
    const bases = yield* object(run["originalUriBaseIds"], `${RUN}.originalUriBaseIds`)
    const diff = bases[STATE_BASES.before] !== undefined
    const artifacts = yield* readArtifacts(run["artifacts"], diff)
    const criteria = yield* readCriteria(driver, invocation)
    const criterionIds = new Set(criteria.map((criterion) => criterion.id))

    const record = {
      tool: {
        name: yield* nonEmptyString(driver["name"], `${RUN}.tool.driver.name`),
        version: yield* string(driver["version"], `${RUN}.tool.driver.version`)
      },
      criteriaFolder: yield* readCriteriaFolder(bases),
      startTime: yield* utcDateTime(invocation["startTimeUtc"], `${RUN}.invocations[0].startTimeUtc`),
      endTime: yield* utcDateTime(invocation["endTimeUtc"], `${RUN}.invocations[0].endTimeUtc`),
      successful: yield* boolean(invocation["executionSuccessful"], `${RUN}.invocations[0].executionSuccessful`),
      criteria,
      artifacts: artifacts.artifacts,
      findings: yield* arrayOf(run["results"], `${RUN}.results`, (result, path) => readFinding(result, path, artifacts, criterionIds))
    }

    const seen = new Set<string>()

    const repeated = record.findings.findIndex(({ guid }) => {
      const known = seen.has(guid)
      seen.add(guid)

      return known
    })

    if (repeated !== -1) {
      return yield* fail(`${RUN}.results[${repeated}].guid`, "前の指摘と同じです")
    }

    return diff
      ? { ...record, kind: "diff" as const, diff: yield* readDiff(run, bases, artifacts) }
      : { ...record, kind: "paths" as const, targets: readTargets(artifacts), files: readFiles(artifacts) }
  })

export const parseSarif = (text: string): ParseResult =>
  Result.match(
    Result.flatMap(
      Result.flatMap(parseJson(text, "結果ファイル"), (log) => object(log, "結果ファイル")),
      readRun
    ),
    {
      onSuccess: (run): ParseResult => ({ ok: true, run }),
      onFailure: (reason): ParseResult => ({ ok: false, reason })
    }
  )
