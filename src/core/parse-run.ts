import { Result } from "effect"
import {
  array,
  arrayOf,
  boolean,
  fail,
  index,
  INDEX_EXPECTED,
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
  sortReplies,
  readVersions,
  type Reply,
  type ReplyValidationError
} from "./finding-response.ts"
import { linesOfReplacement, offsetsOf, type Fix } from "./fix.ts"
import { fencedText } from "./markdown.ts"
import { isSafeRelativePath, isWorkspacePath } from "./paths.ts"
import {
  baseIdOf,
  CRITERIA_BASE,
  FORMAT_VERSION,
  lineSpan,
  MANAGED_SUPPRESSION,
  notPlannedReason,
  reviewRun,
  runProblemMessage,
  SOURCE_ROOT,
  sortChanges,
  STATE_BASES,
  type Criteria,
  type CriterionDocument,
  type DiffChange,
  type DiffInfo,
  type DiffSide,
  type DiffState,
  type Finding,
  type Region,
  type ReviewedDocument,
  type ReviewRun,
  type Revision,
  type Rule,
  type RunInput,
  type RunProblem,
  type RunRecord,
  type SingleDocument,
  type Snapshot,
  type Target
} from "./review-run.ts"
import { GUID_EXPECTED, isGuid, isUuidV4, UUID_V4_EXPECTED } from "./uuid.ts"

type ParseResult = { readonly ok: true; readonly run: ReviewRun } | { readonly ok: false; readonly reason: string }

const RUN = "runs[0]"
const DRIVER = `${RUN}.tool.driver`
const INVOCATION = `${RUN}.invocations[0]`
const NOTIFICATIONS = `${INVOCATION}.toolExecutionNotifications`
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

const OUTSIDE_SNAPSHOT =
  "スナップショットの範囲外です。行と列は、スナップショットの行数と各行の長さ(UTF-16コード単位)の範囲内に収めてください"

const readRegionIn = (value: unknown, path: string, contents: string): Read<Region> =>
  Result.flatMap(readRegion(value, path), (region) =>
    offsetsOf(contents, region) === undefined ? fail(path, OUTSIDE_SNAPSHOT) : Result.succeed(region)
  )

const PLACEHOLDER = /\{\{|\}\}|\{(\d+)\}/gu

const readMessage = (value: unknown, path: string, format: "text" | "markdown" = "text"): Read<string> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const text = yield* string(json[format], `${path}.${format}`)
    const values = (yield* optional(json["arguments"], (v) => arrayOf(v, `${path}.arguments`, string))) ?? []

    if (!text.includes("{") && !text.includes("}")) return text

    const missing = [...text.matchAll(PLACEHOLDER)].find(([, at]) => at !== undefined && Number(at) >= values.length)

    if (missing !== undefined) {
      return yield* fail(`${path}.arguments`, `${missing[0]}に対応する要素がありません`)
    }

    return text.replaceAll(PLACEHOLDER, (match, at: string | undefined) =>
      at === undefined ? match.slice(1) : (values[Number(at)] ?? match)
    )
  })

const readBody = (help: JsonObject, path: string): Read<string> =>
  Result.flatMap(readMessage(help, path, "markdown"), (markdown) => {
    const body = fencedText(markdown, "markdown")

    return body === undefined
      ? fail(`${path}.markdown`, "観点ファイルの本文を、言語名markdownのコードブロックに入れていません")
      : Result.succeed(body)
  })

interface ReadRule {
  readonly rule: Rule
  readonly body: string | undefined
}

const readCriterionBody = (json: JsonObject, path: string, criteria: boolean): Read<string | undefined> =>
  Result.gen(function* () {
    const help = yield* optional(json["help"], (v) => object(v, `${path}.help`))

    return criteria && help !== undefined && help["markdown"] !== undefined ? yield* readBody(help, `${path}.help`) : undefined
  })

const readRule = (value: unknown, path: string, criteria: boolean): Read<ReadRule> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const shortDescription = yield* optional(json["shortDescription"], (v) => readMessage(v, `${path}.shortDescription`))
    const fullDescription = yield* optional(json["fullDescription"], (v) => readMessage(v, `${path}.fullDescription`))
    const helpUri = yield* optional(json["helpUri"], (v) => string(v, `${path}.helpUri`))

    return {
      rule: {
        id: yield* string(json["id"], `${path}.id`),
        ...(shortDescription === undefined ? {} : { shortDescription }),
        ...(fullDescription === undefined ? {} : { fullDescription }),
        ...(helpUri === undefined ? {} : { helpUri })
      },
      body: yield* readCriterionBody(json, path, criteria)
    }
  })

const readNotification = (value: unknown, path: string, rules: ReadonlyArray<Rule>): Read<string> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const rulePath = `${path}.associatedRule`
    const rule = yield* object(json["associatedRule"], rulePath)
    const id = yield* nonEmptyString(rule["id"], `${rulePath}.id`)
    const at = yield* optional(rule["index"], (v) => index(v, `${rulePath}.index`))

    if (at !== undefined && rules[at]?.id !== id) {
      return yield* fail(`${rulePath}.index`, `tool.driver.rulesの${id}を指していません`)
    }

    return id
  })

const readUnfinished = (invocation: JsonObject, rules: ReadonlyArray<Rule>, criteria: boolean): Read<ReadonlyArray<string>> =>
  Result.flatMap(
    optional(invocation["toolExecutionNotifications"], (v) =>
      arrayOf(v, NOTIFICATIONS, (item, path) => readNotification(item, path, rules))
    ),
    (unfinished = []) =>
      criteria || unfinished.length === 0
        ? Result.succeed(unfinished)
        : fail(NOTIFICATIONS, `originalUriBaseIds.${CRITERIA_BASE}の無い実行に、未完了の観点の通知があります`)
  )

interface Previous {
  readonly path: string
  readonly index: number | undefined
}

interface Entry {
  readonly at: number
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
      return yield* fail(`${path}.uri`, `${base}内を指す相対パスではありません(${file})`)
    }

    return { path: file, index: yield* optional(location["index"], (v) => index(v, `${path}.index`)) }
  })

const reviewRunProps = (json: JsonObject): unknown => (isObject(json["properties"]) ? json["properties"]["reviewRun"] : undefined)

const readPrevious = (json: JsonObject, path: string): Read<Previous | undefined> => {
  const props = reviewRunProps(json)
  const previous = isObject(props) ? props["previous"] : undefined

  return optional(previous, (value) => readPreviousLocation(value, `${path}.properties.reviewRun.previous`))
}

const readRoles = (value: unknown, path: string): Read<ReadonlyArray<string>> =>
  value === undefined ? Result.succeed([]) : arrayOf(value, path, string)

interface EntryLocation {
  readonly file: string
  readonly base: string
  readonly side: DiffSide | undefined
}

const readEntryLocation = (json: JsonObject, path: string, diff: boolean): Read<EntryLocation> =>
  Result.gen(function* () {
    const location = yield* object(json["location"], `${path}.location`)
    const base = yield* string(location["uriBaseId"], `${path}.location.uriBaseId`)
    const side = sideOf(base, diff)

    if (side === null) {
      const expected = diff ? `${STATE_BASES.before}か${STATE_BASES.after}` : SOURCE_ROOT

      return yield* fail(`${path}.location.uriBaseId`, `${expected}ではありません(${base})`)
    }

    const uriPath = `${path}.location.uri`

    return { file: yield* uriToPath(yield* nonEmptyString(location["uri"], uriPath), uriPath), base, side }
  })

const readEntryContents = (raw: unknown, path: string): Read<string | undefined> =>
  optional(raw, (value) =>
    Result.flatMap(object(value, `${path}.contents`), (contents) => string(contents["text"], `${path}.contents.text`))
  )

const readEntry = (value: unknown, path: string, diff: boolean): Read<Omit<Entry, "at">> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const { file, base, side } = yield* readEntryLocation(json, path, diff)
    const contents = yield* readEntryContents(json["contents"], path)

    if (contents === undefined ? !isWorkspacePath(file) : !isSafeRelativePath(file)) {
      return yield* fail(`${path}.location.uri`, `${base}内を指す相対パスではありません(${file})`)
    }

    return {
      path: file,
      side,
      roles: yield* readRoles(json["roles"], `${path}.roles`),
      contents,
      previous: yield* readPrevious(json, path)
    }
  })

const entryPath = (at: number): string => `${RUN}.artifacts[${at}]`

const identitiesOf = ({ side, path, roles, contents }: Entry): ReadonlyArray<string> =>
  side === "before"
    ? [...(contents === undefined ? [] : [`contents ${path}`]), ...(roles.includes("deleted") ? [`deleted ${path}`] : [])]
    : [`current ${path}`]

const readEntries = (value: unknown, diff: boolean): Read<ReadonlyArray<Entry>> =>
  Result.gen(function* () {
    const read = yield* arrayOf(value, `${RUN}.artifacts`, (entry, path) => readEntry(entry, path, diff))
    const entries = read.map((entry, at) => Object.assign({ at }, entry))
    const seen = new Set<string>()

    for (const entry of entries) {
      const identities = identitiesOf(entry)

      if (identities.some((identity) => seen.has(identity))) {
        return yield* fail(`${entryPath(entry.at)}.location`, `前の要素と同じファイルです(${baseIdOf(entry.side)} ${entry.path})`)
      }

      for (const identity of identities) seen.add(identity)
    }

    return entries
  })

const missingContents = (path: string, at: number): Read<never> => fail(path, `artifacts[${at}]にcontents.textがありません`)

const previousPath = (at: number): string => `${entryPath(at)}.properties.reviewRun.previous`

const entryMatches = (entry: Entry, file: string, base: string): boolean => entry.path === file && baseIdOf(entry.side) === base

interface Reference {
  readonly file: string
  readonly base: string
  readonly at: number | undefined
}

const readReferenceFields = (json: JsonObject, path: string, indexed: boolean): Read<Reference> =>
  Result.gen(function* () {
    const base = yield* string(json["uriBaseId"], `${path}.uriBaseId`)
    const file = yield* uriToPath(yield* nonEmptyString(json["uri"], `${path}.uri`), `${path}.uri`)
    const raw = json["index"]

    return { file, base, at: indexed || raw !== undefined ? yield* index(raw, `${path}.index`) : undefined }
  })

const resolveReference = <E extends Entry>(entries: ReadonlyArray<E>, { file, base, at }: Reference, path: string): Read<E> => {
  if (at === undefined) {
    const found = entries.find((entry) => entryMatches(entry, file, base))

    return found === undefined ? fail(path, `uriとuriBaseIdの指すファイルがartifactsにありません(${base} ${file})`) : Result.succeed(found)
  }

  const entry = entries[at]

  if (entry === undefined) return fail(`${path}.index`, "artifactsの範囲外です")

  return entryMatches(entry, file, base)
    ? Result.succeed(entry)
    : fail(path, `uriとuriBaseIdが、indexの指すartifacts[${at}]と違います(${base} ${file})`)
}

const readReference = <E extends Entry>(value: unknown, path: string, entries: ReadonlyArray<E>, indexed: boolean): Read<E> =>
  Result.flatMap(
    Result.flatMap(object(value, path), (json) => readReferenceFields(json, path, indexed)),
    (reference) => resolveReference(entries, reference, path)
  )

const readSource = (entries: ReadonlyArray<Entry>, { at, previous }: Entry): Read<Entry | undefined> =>
  previous?.index === undefined
    ? Result.succeed(previous?.index)
    : resolveReference(entries, { file: previous.path, base: STATE_BASES.before, at: previous.index }, previousPath(at))

interface PathFile extends Entry {
  readonly document: SingleDocument | undefined
}

interface DiffFile extends Entry {
  readonly document: ReviewedDocument | undefined
  readonly change: DiffChange | undefined
}

type ReviewedFile<D extends ReviewedDocument> = Entry & { readonly document: D | undefined }

const snapshotOf = ({ path, contents }: Entry): Snapshot | undefined => (contents === undefined ? undefined : { path, contents })

const singleDocument = (entry: Entry): SingleDocument | undefined => {
  const current = snapshotOf(entry)

  return current === undefined ? undefined : { kind: "single", current }
}

const readPathFile = (entries: ReadonlyArray<Entry>, entry: Entry): Read<PathFile> =>
  Result.map(readSource(entries, entry), () => ({ ...entry, document: singleDocument(entry) }))

const diffFile = (entry: Entry, change?: DiffChange, document?: ReviewedDocument): DiffFile => ({ ...entry, change, document })

const readBeforeFile = (entry: Entry): Read<DiffFile> => {
  if (!entry.roles.includes("analysisTarget")) return Result.succeed(diffFile(entry))

  return entry.roles.includes("deleted")
    ? Result.succeed(diffFile(entry, { status: "deleted", before: entry.path, after: null }))
    : fail(`${entryPath(entry.at)}.roles`, "変更前のファイルですが、deletedがありません")
}

const readChangeRole = ({ at, roles }: Entry): Read<ChangeRole | undefined> => {
  const found = CHANGE_ROLES.filter((role) => roles.includes(role))
  const [role] = found
  const path = `${entryPath(at)}.roles`

  if (found.length > 1) return fail(path, "変更の種類が2つ以上あります")

  if (roles.includes("analysisTarget")) return role === undefined ? fail(path, "変更の種類がありません") : Result.succeed(role)

  return role === undefined ? Result.succeed(role) : fail(path, "変更の種類がありますが、analysisTargetがありません")
}

const readBeforeSnapshot = (source: Entry | undefined, path: string): Read<Snapshot> => {
  if (source === undefined) return fail(path, INDEX_EXPECTED)

  const snapshot = snapshotOf(source)

  return snapshot === undefined ? missingContents(path, source.at) : Result.succeed(snapshot)
}

const readChangedFile = (entry: Entry, role: ChangeRole, source: Entry | undefined): Read<DiffFile> => {
  const { path: after, previous } = entry
  const current = snapshotOf(entry)
  const path = previousPath(entry.at)

  if (previous === undefined) {
    if (role !== "added") return fail(path, `${role}ですが、変更前のファイルの情報がありません`)

    const added = { status: role, before: null }

    return Result.succeed(diffFile(entry, { ...added, after }, current === undefined ? undefined : { kind: "compared", ...added, current }))
  }

  const status = role === "added" ? "copied" : role
  const change: DiffChange = { status, before: previous.path, after }

  return current === undefined
    ? Result.succeed(diffFile(entry, change))
    : Result.map(readBeforeSnapshot(source, `${path}.index`), (before) =>
        diffFile(entry, change, { kind: "compared", status, before, current })
      )
}

const readDiffFile = (entries: ReadonlyArray<Entry>, entry: Entry): Read<DiffFile> =>
  Result.gen(function* () {
    const source = yield* readSource(entries, entry)

    if (entry.side === "before") return yield* readBeforeFile(entry)

    const role = yield* readChangeRole(entry)

    return role === undefined ? { ...entry, change: role, document: singleDocument(entry) } : yield* readChangedFile(entry, role, source)
  })

const readGuid = (value: unknown, path: string): Read<string> =>
  Result.flatMap(string(value, path), (text) => (isGuid(text) ? Result.succeed(text) : fail(path, GUID_EXPECTED)))

const REPLY_FIELDS = {
  InvalidId: "id",
  InvalidTime: "timeUtc",
  EmptyAuthor: "author.name",
  AgentCannotDismiss: "state",
  EmptyText: "message.text"
} as const satisfies Readonly<Record<ReplyValidationError["kind"], string>>

const VERSION_FIELDS = { ...REPLY_FIELDS, BeforeLastEdit: "timeUtc" } as const

const readText = (value: unknown, path: string): Read<string> =>
  Result.flatMap(object(value, path), (message) => string(message["text"], `${path}.text`))

const readVersion = (value: unknown, path: string) =>
  Result.gen(function* () {
    const json = yield* object(value, path)

    return { time: yield* string(json["timeUtc"], `${path}.timeUtc`), text: yield* readText(json["message"], `${path}.message`) }
  })

const readReply = (value: unknown, path: string): Read<Reply> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const author = yield* object(json["author"], `${path}.author`)
    const state = yield* optional(json["state"], (v) => oneOf(v, FINDING_STATES, `${path}.state`))

    const input = {
      id: yield* string(json["id"], `${path}.id`),
      time: yield* string(json["timeUtc"], `${path}.timeUtc`),
      author: {
        name: yield* string(author["name"], `${path}.author.name`),
        kind: yield* oneOf(author["kind"], AUTHOR_KINDS, `${path}.author.kind`)
      },
      action: actionOfState(state),
      text: yield* readText(json["message"], `${path}.message`)
    }

    const reply = yield* Result.mapError(
      createReply(input),
      (error) => `${path}.${REPLY_FIELDS[error.kind]}: ${responseErrorMessage(error)}`
    )

    const versionsPath = `${path}.versions`
    const versions = yield* optional(json["versions"], (v) => arrayOf(v, versionsPath, readVersion))

    if (versions === undefined) return reply

    return yield* Result.mapError(readVersions(reply, versions), (invalid) =>
      "at" in invalid
        ? `${versionsPath}[${invalid.at}].${VERSION_FIELDS[invalid.error.kind]}: ${responseErrorMessage(invalid.error)}`
        : `${versionsPath}: ${responseErrorMessage(invalid)}`
    )
  })

export const rawReplies = (result: JsonObject): unknown => {
  const props = reviewRunProps(result)

  return isObject(props) ? props["replies"] : undefined
}

const firstRepeated = (replies: ReadonlyArray<Reply>): number => {
  const seen = new Set<string>()

  return replies.findIndex((reply) => {
    const known = seen.has(reply.id)
    seen.add(reply.id)

    return known
  })
}

const readReplies = (json: JsonObject, path: string): Read<ReadonlyArray<Reply>> =>
  Result.gen(function* () {
    const repliesPath = `${path}.properties.reviewRun.replies`
    const replies = (yield* optional(rawReplies(json), (value) => arrayOf(value, repliesPath, readReply))) ?? []
    const repeated = firstRepeated(replies)

    return repeated === -1 ? sortReplies(replies) : yield* fail(`${repliesPath}[${repeated}].id`, "前の返信と同じidです")
  })

export const isManagedSuppression = (value: unknown): boolean =>
  isObject(value) && value["kind"] === MANAGED_SUPPRESSION.kind && value["status"] === MANAGED_SUPPRESSION.status

const readJustification = (value: unknown, path: string): Read<string> =>
  Result.flatMap(object(value, path), (json) => string(json["justification"], `${path}.justification`))

const checkSuppressions = (json: JsonObject, path: string, reason: string | undefined): Read<void> =>
  Result.gen(function* () {
    const suppressionsPath = `${path}.suppressions`
    const items = (yield* optional(json["suppressions"], (v) => array(v, suppressionsPath))) ?? []

    const managed = yield* Result.all(
      items.flatMap((item, at) => (isManagedSuppression(item) ? [readJustification(item, `${suppressionsPath}[${at}]`)] : []))
    )

    if (reason === undefined) {
      return managed.length === 0 ? undefined : yield* fail(suppressionsPath, "予定なしとしてクローズしていない指摘に抑制があります")
    }

    return managed.length === 1 && managed[0] === reason
      ? undefined
      : yield* fail(suppressionsPath, "最後に予定なしとしてクローズした返信の理由と一致する抑制要素が1件ではありません")
  })

const single = (value: unknown, path: string): Read<unknown> =>
  Result.flatMap(array(value, path), (items) => (items.length === 1 ? Result.succeed(items[0]) : fail(path, "要素が1つではありません")))

interface FixTarget {
  readonly entry: Entry
  readonly contents: string
  readonly region: Region
}

interface ReadReplacement {
  readonly deletedRegion: Region
  readonly insertedContent: string | undefined
}

interface ReadChange {
  readonly entry: Entry
  readonly replacements: ReadonlyArray<ReadReplacement>
}

interface ReadFix {
  readonly description: string | undefined
  readonly changes: ReadonlyArray<ReadChange>
}

const readDeletedRegion = (value: unknown, path: string, contents: string | undefined): Read<Region> =>
  contents === undefined ? readRegion(value, path) : readRegionIn(value, path, contents)

const readReplacement = (value: unknown, path: string, contents: string | undefined): Read<ReadReplacement> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const inserted = yield* optional(json["insertedContent"], (v) => object(v, `${path}.insertedContent`))

    return {
      deletedRegion: yield* readDeletedRegion(json["deletedRegion"], `${path}.deletedRegion`, contents),
      insertedContent: inserted === undefined ? undefined : yield* string(inserted["text"], `${path}.insertedContent.text`)
    }
  })

const readChange = (value: unknown, path: string, entries: ReadonlyArray<Entry>): Read<ReadChange> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const entry = yield* readReference(json["artifactLocation"], `${path}.artifactLocation`, entries, false)

    return {
      entry,
      replacements: yield* arrayOf(json["replacements"], `${path}.replacements`, (item, itemPath) =>
        readReplacement(item, itemPath, entry.contents)
      )
    }
  })

const readFixProposal = (value: unknown, path: string, entries: ReadonlyArray<Entry>): Read<ReadFix> =>
  Result.gen(function* () {
    const json = yield* object(value, path)

    return {
      description: yield* optional(json["description"], (v) => readMessage(v, `${path}.description`)),
      changes: yield* arrayOf(json["artifactChanges"], `${path}.artifactChanges`, (item, itemPath) => readChange(item, itemPath, entries))
    }
  })

const onlyOne = <A>(items: ReadonlyArray<A> | undefined): A | undefined => (items?.length === 1 ? items[0] : undefined)

const supportedFix = (fixes: ReadonlyArray<ReadFix>, target: FixTarget): Fix | undefined => {
  const fix = onlyOne(fixes)
  const change = onlyOne(fix?.changes)
  const replacement = onlyOne(change?.replacements)

  if (fix?.description === undefined || change?.entry !== target.entry || replacement?.insertedContent === undefined) {
    return undefined
  }

  const lines = linesOfReplacement(target.contents, lineSpan(target.region), {
    deletedRegion: replacement.deletedRegion,
    insertedContent: replacement.insertedContent
  })

  return lines === undefined ? undefined : { description: fix.description, lines }
}

const readFixes = (json: JsonObject, path: string, entries: ReadonlyArray<Entry>, target: FixTarget): Read<{ readonly fix?: Fix }> =>
  Result.map(
    optional(json["fixes"], (v) => arrayOf(v, `${path}.fixes`, (item, itemPath) => readFixProposal(item, itemPath, entries))),
    (fixes = []) => {
      const fix = supportedFix(fixes, target)

      return fix === undefined ? {} : { fix }
    }
  )

const readRuleIndex = (json: JsonObject, path: string, ruleId: string, rules: ReadonlyArray<Rule>): Read<void> =>
  Result.flatMap(
    optional(json["ruleIndex"], (v) => index(v, `${path}.ruleIndex`)),
    (at) =>
      at === undefined || rules[at]?.id === ruleId ? Result.void : fail(`${path}.ruleIndex`, `tool.driver.rulesの${ruleId}を指していません`)
  )

interface FindingLocation<D extends ReviewedDocument> {
  readonly entry: Entry
  readonly document: D
  readonly region: Region
}

const readLocation = <D extends ReviewedDocument>(
  json: JsonObject,
  path: string,
  files: ReadonlyArray<ReviewedFile<D>>
): Read<FindingLocation<D>> =>
  Result.gen(function* () {
    const locationPath = `${path}.locations[0]`
    const location = yield* object(yield* single(json["locations"], `${path}.locations`), locationPath)
    const physicalPath = `${locationPath}.physicalLocation`
    const physical = yield* object(location["physicalLocation"], physicalPath)
    const referencePath = `${physicalPath}.artifactLocation`
    const entry = yield* readReference(physical["artifactLocation"], referencePath, files, true)

    if (entry.side === "before") {
      return yield* fail(`${referencePath}.uriBaseId`, `${STATE_BASES.after}ではありません(${STATE_BASES.before})`)
    }

    const { document } = entry

    if (document === undefined) return yield* missingContents(`${referencePath}.index`, entry.at)

    return { entry, document, region: yield* readRegionIn(physical["region"], `${physicalPath}.region`, document.current.contents) }
  })

const readFindingRule = (json: JsonObject, path: string, rules: ReadonlyArray<Rule>): Read<{ readonly ruleId?: string }> =>
  Result.gen(function* () {
    if (rules.length > 0) {
      const ruleId = yield* nonEmptyString(json["ruleId"], `${path}.ruleId`)
      yield* readRuleIndex(json, path, ruleId, rules)

      return { ruleId }
    }

    const ruleId = yield* optional(json["ruleId"], (v) => nonEmptyString(v, `${path}.ruleId`))

    if (ruleId === undefined) {
      return json["ruleIndex"] === undefined ? {} : yield* fail(`${path}.ruleIndex`, "ruleIdが無い指摘には書けません")
    }

    return { ruleId }
  })

const readFinding = <D extends ReviewedDocument>(
  value: unknown,
  path: string,
  files: ReadonlyArray<ReviewedFile<D>>,
  rules: ReadonlyArray<Rule>
): Read<Finding<D>> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const rule = yield* readFindingRule(json, path, rules)
    const { entry, document, region } = yield* readLocation(json, path, files)

    const finding = {
      guid: yield* readGuid(json["guid"], `${path}.guid`),
      ...rule,
      level: yield* oneOf(json["level"], ["error", "warning", "note"], `${path}.level`),
      message: yield* readMessage(json["message"], `${path}.message`),
      document,
      region,
      ...(yield* readFixes(json, path, files, { entry, contents: document.current.contents, region })),
      replies: yield* readReplies(json, path)
    }

    yield* checkSuppressions(json, path, notPlannedReason(finding))

    return finding
  })

const readLabel = (json: JsonObject, path: string): Read<{ readonly label?: string }> =>
  Result.map(
    optional(json["description"], (v) => readMessage(v, `${path}.description`)),
    (label) => (label === undefined ? {} : { label })
  )

const readFolder = (uri: string, path: string): Read<string> =>
  Result.flatMap(uriToPath(uri === "./" ? uri : uri.replace(/\/$/u, ""), path), (folder) =>
    isWorkspacePath(folder) ? Result.succeed(folder) : fail(path, `ワークスペース内のフォルダを指す相対パスではありません(${folder})`)
  )

const readState = (bases: JsonObject, name: string): Read<{ readonly label?: string; readonly folder?: string }> =>
  Result.gen(function* () {
    const path = `${RUN}.originalUriBaseIds.${name}`
    const json = yield* object(bases[name], path)
    const label = yield* readLabel(json, path)
    const uri = yield* optional(json["uri"], (v) => nonEmptyString(v, `${path}.uri`))

    return uri === undefined ? label : { ...label, folder: yield* readFolder(uri, `${path}.uri`) }
  })

const readCriteriaFolder = (bases: JsonObject): Read<string> =>
  Result.gen(function* () {
    const path = `${RUN}.originalUriBaseIds.${CRITERIA_BASE}`
    const json = yield* object(bases[CRITERIA_BASE], path)

    return yield* readFolder(yield* nonEmptyString(json["uri"], `${path}.uri`), `${path}.uri`)
  })

const readRevision = (value: unknown, path: string): Read<Revision> =>
  Result.flatMap(object(value, path), (json) => readRevisionFields(json, path))

const readBefore = (bases: JsonObject, run: JsonObject): Read<DiffState> =>
  Result.gen(function* () {
    const { folder, ...label } = yield* readState(bases, STATE_BASES.before)
    const rawProps = reviewRunProps(run)

    if (folder !== undefined) {
      return isObject(rawProps) && rawProps["baseRevision"] !== undefined
        ? yield* fail(`${RUN}.properties.reviewRun.baseRevision`, `originalUriBaseIds.${STATE_BASES.before}にuriがある時は書けません`)
        : { ...label, folder }
    }

    const props = yield* object((yield* object(run["properties"], `${RUN}.properties`))["reviewRun"], `${RUN}.properties.reviewRun`)

    return { ...label, revision: yield* readRevision(props["baseRevision"], `${RUN}.properties.reviewRun.baseRevision`) }
  })

const readAfter = (bases: JsonObject, run: JsonObject): Read<DiffState> =>
  Result.gen(function* () {
    const { folder, ...label } = yield* readState(bases, STATE_BASES.after)

    if (folder !== undefined) {
      return run["versionControlProvenance"] === undefined
        ? { ...label, folder }
        : yield* fail(`${RUN}.versionControlProvenance`, `originalUriBaseIds.${STATE_BASES.after}にuriがある時は書けません`)
    }

    const provenance = yield* array(run["versionControlProvenance"], `${RUN}.versionControlProvenance`)

    return { ...label, revision: yield* readRevision(provenance[0], `${RUN}.versionControlProvenance[0]`) }
  })

const readDiff = (run: JsonObject, bases: JsonObject, files: ReadonlyArray<DiffFile>): Read<DiffInfo> =>
  Result.gen(function* () {
    return {
      before: yield* readBefore(bases, run),
      after: yield* readAfter(bases, run),
      changes: sortChanges(files.flatMap(({ change }) => (change === undefined ? [] : [change])))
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

const readTargets = (entries: ReadonlyArray<Entry>): ReadonlyArray<Target> => {
  const scanned = entries.filter((entry) => entry.roles.includes("analysisTarget"))
  const paths = new Set(scanned.map((entry) => entry.path))

  return scanned
    .flatMap(({ path, roles }) => (hasAncestor(path, paths) ? [] : [{ path, directory: roles.includes("directory") }]))
    .toSorted((left, right) => (left.path < right.path ? -1 : 1))
}

const readFiles = (entries: ReadonlyArray<Entry>): ReadonlyArray<string> =>
  [
    ...new Set(entries.flatMap(({ path, roles }) => (roles.includes("analysisTarget") && !roles.includes("directory") ? [path] : [])))
  ].toSorted()

const FORMAT_VERSION_PATH = "properties.reviewRun.formatVersion"

const readFormatVersion = (log: JsonObject): Read<void> =>
  Result.gen(function* () {
    yield* oneOf(log["version"], ["2.1.0"], "version")
    const properties = yield* object(log["properties"], "properties")
    const props = yield* object(properties["reviewRun"], "properties.reviewRun")
    const version = yield* positiveInteger(props["formatVersion"], FORMAT_VERSION_PATH)

    return version === FORMAT_VERSION
      ? undefined
      : yield* fail(
          FORMAT_VERSION_PATH,
          `このReviewdeskで対応していない形式のバージョンです(${version})。対応しているのは${FORMAT_VERSION}だけです`
        )
  })

const readRunGuid = (run: JsonObject): Read<string> =>
  Result.gen(function* () {
    const path = `${RUN}.automationDetails`
    const guid = yield* string((yield* object(run["automationDetails"], path))["guid"], `${path}.guid`)

    return isUuidV4(guid) ? guid : yield* fail(`${path}.guid`, UUID_V4_EXPECTED)
  })

const readTool = (driver: JsonObject) =>
  Result.gen(function* () {
    const version = yield* optional(driver["version"], (v) => string(v, `${DRIVER}.version`))
    const informationUri = yield* optional(driver["informationUri"], (v) => string(v, `${DRIVER}.informationUri`))

    return {
      name: yield* nonEmptyString(driver["name"], `${DRIVER}.name`),
      ...(version === undefined ? {} : { version }),
      ...(informationUri === undefined ? {} : { informationUri })
    }
  })

const readTimes = (invocation: JsonObject) =>
  Result.gen(function* () {
    const startTime = yield* utcDateTime(invocation["startTimeUtc"], `${INVOCATION}.startTimeUtc`)
    const endTime = yield* utcDateTime(invocation["endTimeUtc"], `${INVOCATION}.endTimeUtc`)

    if (Date.parse(endTime) < Date.parse(startTime)) {
      return yield* fail(`${INVOCATION}.endTimeUtc`, "開始時刻(startTimeUtc)より前です")
    }

    return {
      startTime,
      endTime,
      successful: yield* boolean(invocation["executionSuccessful"], `${INVOCATION}.executionSuccessful`)
    }
  })

const readCriteria = (
  bases: JsonObject,
  read: ReadonlyArray<ReadRule>,
  unfinished: ReadonlyArray<string>
): Read<{ readonly criteria?: Criteria }> => {
  if (bases[CRITERIA_BASE] === undefined) return Result.succeed({})

  const documents = read.flatMap(({ rule, body }): ReadonlyArray<CriterionDocument> =>
    body === undefined ? [] : [{ ruleId: rule.id, body }]
  )

  return Result.map(readCriteriaFolder(bases), (folder) => ({ criteria: { folder, documents, unfinished } }))
}

const problemPath = (problem: RunProblem): string => {
  if (problem.kind === "EmptyCriteria") return `${RUN}.originalUriBaseIds.${CRITERIA_BASE}`

  if (problem.kind === "NotHttpUri") {
    return problem.rule === undefined ? `${DRIVER}.informationUri` : `${DRIVER}.rules[${problem.rule}].helpUri`
  }

  if (problem.kind === "MissingRule" || problem.kind === "UnknownRule") return `${RUN}.results[${problem.finding}].ruleId`

  if (problem.kind === "DuplicateGuid") return `${RUN}.results[${problem.finding}].guid`

  if ("finding" in problem) return `${RUN}.results[${problem.finding}].locations[0]`

  if (problem.kind === "UnknownCriterion") {
    return problem.where === "unfinished" ? `${NOTIFICATIONS}[${problem.at}].associatedRule.id` : `${DRIVER}.rules`
  }

  return `${DRIVER}.rules[${problem.rule}].id`
}

interface Parts {
  readonly run: JsonObject
  readonly driver: JsonObject
  readonly invocation: JsonObject
  readonly bases: JsonObject
  readonly criteria: boolean
  readonly rules: ReadonlyArray<ReadRule>
}

const readParts = (log: JsonObject): Read<Parts> =>
  Result.gen(function* () {
    yield* readFormatVersion(log)
    const run = yield* object(yield* single(log["runs"], "runs"), RUN)
    const driver = yield* object((yield* object(run["tool"], `${RUN}.tool`))["driver"], DRIVER)
    const invocation = yield* object(yield* single(run["invocations"], `${RUN}.invocations`), INVOCATION)
    yield* oneOf(run["columnKind"], ["utf16CodeUnits"], `${RUN}.columnKind`)
    const bases = (yield* optional(run["originalUriBaseIds"], (v) => object(v, `${RUN}.originalUriBaseIds`))) ?? {}
    const criteria = bases[CRITERIA_BASE] !== undefined
    const rules = yield* arrayOf(driver["rules"], `${DRIVER}.rules`, (value, path) => readRule(value, path, criteria))

    return { run, driver, invocation, bases, criteria, rules }
  })

const readRecord = <D extends ReviewedDocument>(
  { run, driver, invocation, bases, criteria, rules: read }: Parts,
  files: ReadonlyArray<ReviewedFile<D>>
): Read<RunRecord<D>> =>
  Result.gen(function* () {
    const rules = read.map(({ rule }) => rule)
    const unfinished = yield* readUnfinished(invocation, rules, criteria)

    return {
      guid: yield* readRunGuid(run),
      tool: yield* readTool(driver),
      ...(yield* readTimes(invocation)),
      rules,
      ...(yield* readCriteria(bases, read, unfinished)),
      findings: yield* arrayOf(run["results"], `${RUN}.results`, (result, path) => readFinding(result, path, files, rules))
    }
  })

const readInput = (parts: Parts): Read<RunInput> =>
  Result.gen(function* () {
    const { run, bases } = parts
    const diff = bases[STATE_BASES.before] !== undefined
    const entries = yield* readEntries(run["artifacts"], diff)

    if (diff) {
      const files = yield* Result.all(entries.map((entry) => readDiffFile(entries, entry)))

      return { ...(yield* readRecord(parts, files)), kind: "diff", diff: yield* readDiff(run, bases, files) }
    }

    const files = yield* Result.all(entries.map((entry) => readPathFile(entries, entry)))

    return { ...(yield* readRecord(parts, files)), kind: "paths", targets: readTargets(entries), files: readFiles(entries) }
  })

export const readRun = (log: JsonObject): Read<ReviewRun> =>
  Result.gen(function* () {
    const input = yield* readInput(yield* readParts(log))

    return yield* Result.mapError(reviewRun(input), (problems) =>
      problems.map((problem) => `${problemPath(problem)}: ${runProblemMessage(problem)}`).join("\n")
    )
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
