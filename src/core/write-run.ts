import { replaceLines } from "./fix.ts"
import { replyId, replyState, replyText, sortReplies, type Reply } from "./finding-response.ts"
import { fencedBlock } from "./markdown.ts"
import { folderUri, pathToUri } from "./paths.ts"
import {
  baseIdOf,
  beforeOf,
  CRITERIA_BASE,
  criterionDocument,
  documentsOf,
  FORMAT_VERSION,
  lineSpan,
  MANAGED_SUPPRESSION,
  notPlannedReason,
  ruleLabel,
  SOURCE_ROOT,
  STATE_BASES,
  type CriterionDocument,
  type DiffChange,
  type DiffSide,
  type DiffState,
  type Finding,
  type ReviewedDocument,
  type ReviewRun,
  type Revision,
  type Rule,
  type Snapshot
} from "./review-run.ts"

const SCHEMA_URI = "https://json.schemastore.org/sarif-2.1.0.json"

const UNFINISHED_MESSAGE = "この観点のレビューを終えていません"

const escapeBraces = (text: string): string => text.replaceAll("{", "{{").replaceAll("}", "}}")

const messageOf = (text: string | undefined) => (text === undefined ? undefined : { text: escapeBraces(text) })

const ruleJson = (rule: Rule, document: CriterionDocument | undefined) => {
  const shortDescription = messageOf(rule.shortDescription)
  const fullDescription = messageOf(rule.fullDescription)

  return {
    id: rule.id,
    ...(shortDescription === undefined ? {} : { shortDescription }),
    ...(fullDescription === undefined ? {} : { fullDescription }),
    ...(rule.helpUri === undefined ? {} : { helpUri: rule.helpUri }),
    ...(document === undefined
      ? {}
      : {
          help: {
            text: escapeBraces(rule.fullDescription ?? ruleLabel(rule)),
            markdown: escapeBraces(fencedBlock(document.body, "markdown"))
          }
        })
  }
}

const locationOf = (side: DiffSide | undefined, path: string) => ({ uri: pathToUri(path), uriBaseId: baseIdOf(side) })

const stateJson = (state: DiffState) => ({
  ...(state.folder === undefined ? {} : { uri: folderUri(state.folder), uriBaseId: SOURCE_ROOT }),
  ...(state.label === undefined ? {} : { description: { text: escapeBraces(state.label) } })
})

interface ProvenanceJson extends Revision {
  readonly mappedTo: { readonly uriBaseId: string }
}

const basesJson = (run: ReviewRun) => {
  const bases = {
    ...(run.criteria === undefined ? {} : { [CRITERIA_BASE]: { uri: folderUri(run.criteria.folder), uriBaseId: SOURCE_ROOT } }),
    ...(run.kind === "diff" ? { [STATE_BASES.before]: stateJson(run.diff.before), [STATE_BASES.after]: stateJson(run.diff.after) } : {})
  }

  return Object.keys(bases).length === 0 ? {} : { originalUriBaseIds: bases }
}

const provenanceJson = (run: ReviewRun): { readonly versionControlProvenance?: Array<ProvenanceJson> } =>
  run.kind === "diff" && run.diff.after.revision !== undefined
    ? { versionControlProvenance: [{ ...run.diff.after.revision, mappedTo: { uriBaseId: STATE_BASES.after } }] }
    : {}

interface StoredFile {
  readonly side: DiffSide | undefined
  readonly snapshot: Snapshot
  readonly document?: ReviewedDocument
}

interface FileTable {
  readonly files: ReadonlyArray<StoredFile>
  readonly locate: (side: DiffSide | undefined, path: string) => ReturnType<typeof locationOf> & { readonly index: number | undefined }
}

const currentSide = (run: ReviewRun): DiffSide | undefined => (run.kind === "diff" ? "after" : undefined)

const fileKey = (side: DiffSide | undefined, path: string): string => `${side ?? ""}/${path}`

type KeyedFile = readonly [key: string, file: StoredFile]

const keyedFiles = (side: DiffSide | undefined, document: ReviewedDocument): ReadonlyArray<KeyedFile> => {
  const { current } = document
  const before = beforeOf(document)
  const stored: KeyedFile = [fileKey(side, current.path), { side, snapshot: current, document }]

  return before === null ? [stored] : [stored, [fileKey("before", before.path), { side: "before", snapshot: before }]]
}

const fileTable = (run: ReviewRun): FileTable => {
  const side = currentSide(run)
  const stored = new Map([...documentsOf(run).values()].flatMap((document) => keyedFiles(side, document)))
  const ordered = [...stored].toSorted(([left], [right]) => (left < right ? -1 : 1))
  const indexes = new Map(ordered.map(([key], at) => [key, at]))

  return {
    files: ordered.map(([, file]) => file),
    locate: (of, path) => ({ ...locationOf(of, path), index: indexes.get(fileKey(of, path)) })
  }
}

const CHANGE_ROLES = { added: "added", copied: "added", modified: "modified", renamed: "renamed" } as const

const rolesOf = (run: ReviewRun, { document }: StoredFile) => {
  if (document === undefined) return []

  if (document.kind === "compared") return ["analysisTarget" as const, CHANGE_ROLES[document.status]]

  if (run.kind === "diff") return ["resultFile" as const, "unmodified" as const]

  return run.files.includes(document.current.path) ? ["analysisTarget" as const] : ["resultFile" as const]
}

const previousJson = (document: ReviewedDocument | undefined, { locate }: FileTable) => {
  const before = document === undefined ? null : beforeOf(document)

  return before === null ? {} : { properties: { reviewRun: { previous: locate("before", before.path) } } }
}

const snapshotJson = (run: ReviewRun, file: StoredFile, table: FileTable) => {
  const roles = rolesOf(run, file)

  return {
    location: locationOf(file.side, file.snapshot.path),
    ...(roles.length === 0 ? {} : { roles }),
    contents: { text: file.snapshot.contents },
    ...previousJson(file.document, table)
  }
}

const pathEntries = (run: Extract<ReviewRun, { kind: "paths" }>) => {
  const documents = documentsOf(run)
  const directories = new Set(run.targets.filter((target) => target.directory).map((target) => target.path))
  const paths = [...new Set([...run.files, ...directories])].toSorted()

  return paths.flatMap((path) =>
    documents.has(path)
      ? []
      : [
          {
            location: locationOf(undefined, path),
            roles: directories.has(path) ? ["analysisTarget" as const, "directory" as const] : ["analysisTarget" as const]
          }
        ]
  )
}

const changeEntry = (change: DiffChange) => {
  if (change.after === null) {
    return { location: locationOf("before", change.before), roles: ["analysisTarget" as const, "deleted" as const] }
  }

  return {
    location: locationOf("after", change.after),
    roles: ["analysisTarget" as const, CHANGE_ROLES[change.status]],
    ...(change.before === null ? {} : { properties: { reviewRun: { previous: locationOf("before", change.before) } } })
  }
}

const changeEntries = (run: Extract<ReviewRun, { kind: "diff" }>) => {
  const documents = documentsOf(run)

  return run.diff.changes.filter(({ after }) => after === null || !documents.has(after)).map((change) => changeEntry(change))
}

const artifactsJson = (run: ReviewRun, table: FileTable) => [
  ...table.files.map((file) => snapshotJson(run, file, table)),
  ...(run.kind === "paths" ? pathEntries(run) : changeEntries(run))
]

const ruleIndexOf = (run: ReviewRun, ruleId: string): number => run.rules.findIndex((rule) => rule.id === ruleId)

const unfinished = (run: ReviewRun) =>
  (run.criteria?.unfinished ?? []).map((id) => ({
    level: "error" as const,
    message: { text: UNFINISHED_MESSAGE },
    associatedRule: { id, index: ruleIndexOf(run, id) }
  }))

export const replyJson = (reply: Reply) => {
  const state = replyState(reply)

  return {
    id: replyId(reply),
    timeUtc: reply.time,
    author: { name: reply.author.name, kind: reply.author.kind },
    message: { text: replyText(reply) },
    ...(state === undefined ? {} : { state })
  }
}

const versionsJson = ({ versions }: Reply) =>
  versions === undefined ? {} : { versions: versions.map(({ time, text }) => ({ timeUtc: time, message: { text } })) }

export const storedReplyJson = (reply: Reply) => ({ ...replyJson(reply), ...versionsJson(reply) })

export const suppressionsJson = (finding: Pick<Finding, "replies">) => {
  const reason = notPlannedReason(finding)

  return reason === undefined ? [] : [{ ...MANAGED_SUPPRESSION, justification: reason }]
}

const repliesJson = (finding: Finding) => ({
  suppressions: suppressionsJson(finding),
  ...(finding.replies.length === 0
    ? {}
    : { properties: { reviewRun: { replies: sortReplies(finding.replies).map((reply) => storedReplyJson(reply)) } } })
})

type FindingLocation = ReturnType<FileTable["locate"]>

const fixesJson = ({ document, fix, region }: Finding, artifactLocation: FindingLocation) => {
  if (fix === undefined) return {}

  const replacement = replaceLines(document.current.contents, lineSpan(region), fix.lines)

  return {
    fixes: [
      {
        description: { text: escapeBraces(fix.description) },
        artifactChanges: [
          {
            artifactLocation,
            replacements: [{ deletedRegion: replacement.deletedRegion, insertedContent: { text: replacement.insertedContent } }]
          }
        ]
      }
    ]
  }
}

const invocationJson = (run: ReviewRun) => ({
  executionSuccessful: run.successful,
  startTimeUtc: run.startTime,
  endTimeUtc: run.endTime,
  toolExecutionNotifications: unfinished(run)
})

const driverJson = (run: ReviewRun) => {
  const { name, version, informationUri } = run.tool

  return {
    name,
    ...(version === undefined ? {} : { version, fullName: `${name} ${version}` }),
    ...(informationUri === undefined ? {} : { informationUri }),
    rules: run.rules.map((rule) => ruleJson(rule, criterionDocument(run, rule.id)))
  }
}

const resultJson = (run: ReviewRun, finding: Finding, { locate }: FileTable) => {
  const artifactLocation = locate(currentSide(run), finding.document.current.path)

  return {
    guid: finding.guid,
    ...(finding.ruleId === undefined ? {} : { ruleId: finding.ruleId, ruleIndex: ruleIndexOf(run, finding.ruleId) }),
    level: finding.level,
    message: { text: escapeBraces(finding.message) },
    locations: [{ physicalLocation: { artifactLocation, region: finding.region } }],
    ...fixesJson(finding, artifactLocation),
    ...repliesJson(finding)
  }
}

export const toSarif = (run: ReviewRun) => {
  const table = fileTable(run)

  return {
    $schema: SCHEMA_URI,
    version: "2.1.0" as const,
    runs: [
      {
        tool: { driver: driverJson(run) },
        automationDetails: { guid: run.guid },
        invocations: [invocationJson(run)],
        ...basesJson(run),
        ...provenanceJson(run),
        columnKind: "utf16CodeUnits" as const,
        artifacts: artifactsJson(run, table),
        results: run.findings.map((finding) => resultJson(run, finding, table)),
        ...(run.kind === "diff" && run.diff.before.revision !== undefined
          ? { properties: { reviewRun: { baseRevision: run.diff.before.revision } } }
          : {})
      }
    ],
    properties: { reviewRun: { formatVersion: FORMAT_VERSION } }
  }
}

export const renderSarif = (run: ReviewRun): string => `${JSON.stringify(toSarif(run), undefined, 2)}\n`
