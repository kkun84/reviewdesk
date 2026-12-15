import { replaceLines, type Fix } from "./fix.ts"
import { fencedBlock } from "./markdown.ts"
import { baseName, folderUri, pathToUri } from "./paths.ts"

export const RESULT_EXTENSION = ".swarm-review.sarif"

export const resultFile = (historyFolder: string, runId: string): string => `${historyFolder}/${runId}${RESULT_EXTENSION}`

export const isResultFile = (name: string): boolean => name.length > RESULT_EXTENSION.length && name.endsWith(RESULT_EXTENSION)

export const resultId = (path: string): string => {
  const name = baseName(path)

  return isResultFile(name) ? name.slice(0, -RESULT_EXTENSION.length) : name
}

export type ReviewKind = "paths" | "diff"

export type Level = "error" | "warning" | "note"

export type DiffSide = "before" | "after"

export interface Region {
  readonly startLine: number
  readonly startColumn?: number
  readonly endLine?: number
  readonly endColumn?: number
}

export interface LineSpan {
  readonly startLine: number
  readonly endLine: number
}

export const lineSpan = (region: Region): LineSpan => {
  const end = region.endLine ?? region.startLine

  return { startLine: region.startLine, endLine: end > region.startLine && region.endColumn === 1 ? end - 1 : end }
}

export interface Target {
  readonly path: string
  readonly directory: boolean
}

export interface Criterion {
  readonly id: string
  readonly shortDescription: string
  readonly completed: boolean
}

export interface CriterionDocument {
  readonly fullDescription: string
  readonly helpUri?: string
  readonly body: string
}

export interface DocumentedCriterion extends Criterion {
  readonly document: CriterionDocument
}

export interface Artifact {
  readonly side: DiffSide | undefined
  readonly path: string
  readonly contents: string
}

export type FindingState = "open" | "completed" | "not_planned"

export const FINDING_STATES: ReadonlyArray<FindingState> = ["open", "completed", "not_planned"]

type AuthorKind = "person" | "agent"

export const AUTHOR_KINDS: ReadonlyArray<AuthorKind> = ["person", "agent"]

export interface Author {
  readonly name: string
  readonly kind: AuthorKind
}

export interface Reply {
  readonly time: string
  readonly author: Author
  readonly text: string
  readonly state?: FindingState
}

export interface Finding {
  readonly guid: string
  readonly criterionId: string
  readonly level: Level
  readonly message: string
  readonly artifactIndex: number
  readonly region: Region
  readonly fix?: Fix
  readonly replies: ReadonlyArray<Reply>
}

type Answered = Pick<Finding, "replies">

const lastStateChange = (finding: Answered): Reply | undefined => finding.replies.findLast((reply) => reply.state !== undefined)

export const stateOf = (finding: Answered): FindingState => lastStateChange(finding)?.state ?? "open"

export const notPlannedReason = (finding: Answered): string | undefined => {
  const last = lastStateChange(finding)

  return last?.state === "not_planned" ? last.text : undefined
}

export const requiresAction = (finding: Finding): boolean => finding.level !== "note" && stateOf(finding) === "open"

export type DiffStatus = "added" | "deleted" | "modified" | "renamed" | "copied"

export type DiffPairOf<A> =
  | { readonly status: "added"; readonly before: null; readonly after: A }
  | { readonly status: "deleted"; readonly before: A; readonly after: null }
  | { readonly status: "modified" | "renamed" | "copied"; readonly before: A; readonly after: A }

export type DiffPair = DiffPairOf<number>

export type DiffChange = DiffPairOf<string>

const changeKey = (change: DiffChange): string => `${change.after ?? change.before}\u0000${change.status}`

export const sortChanges = (changes: ReadonlyArray<DiffChange>): ReadonlyArray<DiffChange> =>
  changes.toSorted((left, right) => (changeKey(left) < changeKey(right) ? -1 : 1))

export const DIFF_STATUSES: ReadonlyArray<DiffStatus> = ["added", "deleted", "modified", "renamed", "copied"]

export const diffPair = <A>(status: DiffStatus, before: A | null, after: A | null): DiffPairOf<A> | undefined => {
  if (status === "added") return before === null && after !== null ? { status, before: null, after } : undefined

  if (status === "deleted") return before !== null && after === null ? { status, before, after: null } : undefined

  return before !== null && after !== null ? { status, before, after } : undefined
}

export const pairWithAfter = <A>(pairs: ReadonlyArray<DiffPairOf<A>>, after: A): number | undefined => {
  const at = pairs.findIndex((pair) => pair.after === after)

  return at === -1 ? undefined : at
}

export interface Revision {
  readonly repositoryUri: string
  readonly revisionId: string
  readonly branch?: string
}

export interface DiffBaseline {
  readonly label?: string
  readonly revision: Revision
}

export type DiffState =
  | (DiffBaseline & { readonly workingTree?: never })
  | { readonly label?: string; readonly workingTree: string; readonly revision?: never }

export interface DiffInfo {
  readonly before: DiffBaseline
  readonly after: DiffState
  readonly changes: ReadonlyArray<DiffChange>
  readonly pairs: ReadonlyArray<DiffPair>
}

export const SOURCE_ROOT = "%SRCROOT%"

export const STATE_BASES = { before: "BEFORE", after: "AFTER" } as const

const baseIdOf = (side: DiffSide | undefined): string => (side === undefined ? SOURCE_ROOT : STATE_BASES[side])

const UNFINISHED_MESSAGE = "この観点のレビューを終えていません"

interface RunRecord<C extends Criterion> {
  readonly tool: { readonly name: string; readonly version: string }
  readonly startTime: string
  readonly endTime: string
  readonly successful: boolean
  readonly criteria: ReadonlyArray<C>
  readonly artifacts: ReadonlyArray<Artifact>
  readonly findings: ReadonlyArray<Finding>
}

export type ReviewRun<C extends Criterion = Criterion> =
  | (RunRecord<C> & { readonly kind: "paths"; readonly targets: ReadonlyArray<Target>; readonly files: ReadonlyArray<string> })
  | (RunRecord<C> & { readonly kind: "diff"; readonly diff: DiffInfo })

const SCHEMA_URI = "https://json.schemastore.org/sarif-2.1.0.json"
const INFORMATION_URI = "https://github.com/kkun84/swarm-review"

const escapeBraces = (text: string): string => text.replaceAll("{", "{{").replaceAll("}", "}}")

const ruleJson = ({ id, shortDescription, document }: DocumentedCriterion) => ({
  id,
  shortDescription: { text: escapeBraces(shortDescription) },
  fullDescription: { text: escapeBraces(document.fullDescription) },
  ...(document.helpUri === undefined ? {} : { helpUri: document.helpUri }),
  help: { text: escapeBraces(document.fullDescription), markdown: escapeBraces(fencedBlock(document.body, "markdown")) }
})

const locationOf = (side: DiffSide | undefined, path: string) => ({ uri: pathToUri(path), uriBaseId: baseIdOf(side) })

const stateJson = (state: DiffState) => ({
  ...(state.workingTree === undefined ? {} : { uri: folderUri(state.workingTree), uriBaseId: SOURCE_ROOT }),
  ...(state.label === undefined ? {} : { description: { text: state.label } })
})

interface ProvenanceJson extends Revision {
  readonly mappedTo: { readonly uriBaseId: string }
}

const diffJson = (
  diff: DiffInfo
): {
  readonly originalUriBaseIds: Record<string, ReturnType<typeof stateJson>>
  readonly versionControlProvenance?: Array<ProvenanceJson>
} => {
  const originalUriBaseIds = { [STATE_BASES.before]: stateJson(diff.before), [STATE_BASES.after]: stateJson(diff.after) }

  return diff.after.revision === undefined
    ? { originalUriBaseIds }
    : { originalUriBaseIds, versionControlProvenance: [{ ...diff.after.revision, mappedTo: { uriBaseId: STATE_BASES.after } }] }
}

const CHANGE_ROLES = { added: "added", copied: "added", modified: "modified", renamed: "renamed", deleted: "deleted" } as const

const changeRole = (pair: DiffPair | undefined) => (pair === undefined ? ("unmodified" as const) : CHANGE_ROLES[pair.status])

const pairOf = (run: ReviewRun, artifact: Artifact, at: number): DiffPair | undefined => {
  if (run.kind !== "diff" || artifact.side !== "after") return undefined

  const owner = pairWithAfter(run.diff.pairs, at)

  return owner === undefined ? undefined : run.diff.pairs[owner]
}

const previousOf = (run: ReviewRun, pair: DiffPair | undefined) => {
  const before = pair?.before ?? null

  if (before === null) {
    return {}
  }

  const source = run.artifacts[before]

  if (source === undefined) {
    return {}
  }

  return { properties: { reviewRun: { previous: { ...locationOf(source.side, source.path), index: before } } } }
}

const isScanned = (run: ReviewRun, artifact: Artifact, pair: DiffPair | undefined): boolean =>
  run.kind === "paths" ? run.files.includes(artifact.path) : pair !== undefined

const scanRole = (run: ReviewRun, artifact: Artifact, pair: DiffPair | undefined, at: number) => {
  if (isScanned(run, artifact, pair)) return ["analysisTarget" as const]

  return run.findings.some((finding) => finding.artifactIndex === at) ? ["resultFile" as const] : []
}

const artifactJson = (run: ReviewRun, artifact: Artifact, at: number) => {
  const pair = pairOf(run, artifact, at)

  const roles = [...scanRole(run, artifact, pair, at), ...(artifact.side === "after" ? [changeRole(pair)] : [])]

  return {
    location: locationOf(artifact.side, artifact.path),
    ...(roles.length === 0 ? {} : { roles }),
    contents: { text: artifact.contents },
    ...previousOf(run, pair)
  }
}

const pathEntries = (run: Extract<ReviewRun, { kind: "paths" }>) => {
  const snapshots = new Set(run.artifacts.map((artifact) => artifact.path))
  const directories = new Set(run.targets.filter((target) => target.directory).map((target) => target.path))
  const paths = [...new Set([...run.files, ...directories])].toSorted()

  return paths.flatMap((path) =>
    snapshots.has(path)
      ? []
      : [
          {
            location: locationOf(undefined, path),
            roles: directories.has(path) ? ["analysisTarget" as const, "directory" as const] : ["analysisTarget" as const]
          }
        ]
  )
}

const isSnapshotted = (run: Extract<ReviewRun, { kind: "diff" }>, change: DiffChange): boolean =>
  run.diff.pairs.some((pair) => pair.after !== null && run.artifacts[pair.after]?.path === change.after)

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

const listedArtifacts = (run: ReviewRun) =>
  run.kind === "paths"
    ? pathEntries(run)
    : run.diff.changes.filter((change) => !isSnapshotted(run, change)).map((change) => changeEntry(change))

const unfinished = (run: ReviewRun) =>
  run.criteria.flatMap((criterion, at) =>
    criterion.completed
      ? []
      : [{ level: "error" as const, message: { text: UNFINISHED_MESSAGE }, associatedRule: { id: criterion.id, index: at } }]
  )

export const replyJson = (reply: Reply) => ({
  timeUtc: reply.time,
  author: { name: reply.author.name, kind: reply.author.kind },
  message: { text: reply.text },
  ...(reply.state === undefined ? {} : { state: reply.state })
})

export const suppressionsJson = (finding: Answered) => {
  const reason = notPlannedReason(finding)

  return reason === undefined ? [] : [{ kind: "external" as const, status: "accepted" as const, justification: reason }]
}

const repliesJson = (finding: Finding) => ({
  suppressions: suppressionsJson(finding),
  ...(finding.replies.length === 0 ? {} : { properties: { reviewRun: { replies: finding.replies.map((reply) => replyJson(reply)) } } })
})

const fixesJson = (finding: Finding, artifact: Artifact | undefined) => {
  if (finding.fix === undefined || artifact === undefined) return {}

  const replacement = replaceLines(artifact.contents, lineSpan(finding.region), finding.fix.lines)

  return {
    fixes: [
      {
        description: { text: escapeBraces(finding.fix.description) },
        artifactChanges: [
          {
            artifactLocation: { ...locationOf(artifact.side, artifact.path), index: finding.artifactIndex },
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

export const toSarif = (run: ReviewRun<DocumentedCriterion>) => ({
  $schema: SCHEMA_URI,
  version: "2.1.0" as const,
  runs: [
    {
      tool: {
        driver: {
          name: run.tool.name,
          version: run.tool.version,
          fullName: `${run.tool.name} ${run.tool.version}`,
          informationUri: INFORMATION_URI,
          rules: run.criteria.map((criterion) => ruleJson(criterion))
        }
      },
      invocations: [invocationJson(run)],
      ...(run.kind === "diff" ? diffJson(run.diff) : {}),
      columnKind: "utf16CodeUnits" as const,
      artifacts: [...run.artifacts.map((artifact, at) => artifactJson(run, artifact, at)), ...listedArtifacts(run)],
      results: run.findings.map((finding) => {
        const artifact = run.artifacts[finding.artifactIndex]

        return {
          guid: finding.guid,
          ruleId: finding.criterionId,
          ruleIndex: run.criteria.findIndex((criterion) => criterion.id === finding.criterionId),
          level: finding.level,
          message: { text: escapeBraces(finding.message) },
          locations: [
            {
              physicalLocation: {
                artifactLocation: {
                  ...(artifact === undefined ? {} : locationOf(artifact.side, artifact.path)),
                  index: finding.artifactIndex
                },
                region: finding.region
              }
            }
          ],
          ...fixesJson(finding, artifact),
          ...repliesJson(finding)
        }
      }),
      ...(run.kind === "diff" ? { properties: { reviewRun: { baseRevision: run.diff.before.revision } } } : {})
    }
  ]
})

export const renderSarif = (run: ReviewRun<DocumentedCriterion>): string => `${JSON.stringify(toSarif(run), undefined, 2)}\n`
