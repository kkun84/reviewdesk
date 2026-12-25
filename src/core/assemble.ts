import { Result } from "effect"
import type { DiffFolders, DiffSpec } from "./diff-spec.ts"
import type { FindingDraft } from "./findings.ts"
import { joinPath } from "./paths.ts"
import {
  reviewRun,
  sortChanges,
  type CriterionDocument,
  type DiffChange,
  type DiffSide,
  type Finding,
  type ReviewedDocument,
  type ReviewRun,
  type Rule,
  type RunProblems,
  type SingleDocument,
  type Snapshot,
  type Target,
  type Tool
} from "./review-run.ts"
import { UUID_BYTES, uuidsFromBytes } from "./uuid.ts"

interface FileLocation {
  readonly side: DiffSide | undefined
  readonly path: string
}

export interface FileNeed {
  readonly location: FileLocation
  readonly file: string
  readonly sources: ReadonlyArray<string>
}

export interface LoadedFile extends FileNeed {
  readonly contents: string
}

export interface PathsSubject {
  readonly kind: "paths"
  readonly targets: ReadonlyArray<Target>
}

export interface DiffSubject {
  readonly kind: "diff"
  readonly spec: DiffSpec
  readonly folders: DiffFolders
  readonly changesFile: string
}

export type Subject = PathsSubject | DiffSubject

type DocumentedDraft<D extends ReviewedDocument = ReviewedDocument> = FindingDraft & { readonly document: D }

export type ReviewedSubject =
  | (PathsSubject & { readonly findings: ReadonlyArray<DocumentedDraft<SingleDocument>> })
  | (DiffSubject & { readonly findings: ReadonlyArray<DocumentedDraft> })

const rootOf = (subject: Subject, side: DiffSide | undefined): string =>
  subject.kind === "diff" && side !== undefined ? subject.folders[side] : ""

const keyOf = ({ side, path }: FileLocation): string => `${side ?? ""}/${path}`

type ReviewedChange = Exclude<DiffChange, { readonly status: "deleted" }>

interface SourcedChange {
  readonly change: ReviewedChange
  readonly source: string
}

const changesByAfter = ({ spec, changesFile }: DiffSubject): ReadonlyMap<string, SourcedChange> => {
  const found = new Map<string, SourcedChange>()

  for (const [at, change] of spec.changes.entries()) {
    if (change.status !== "deleted") found.set(change.after, { change, source: `${changesFile}: changes[${at}]` })
  }

  return found
}

type SourcedFile = Pick<FindingDraft, "source"> & { readonly location: FileLocation }

const changedSides = (found: SourcedChange | undefined): ReadonlyArray<SourcedFile> => {
  if (found === undefined) return []

  const { change, source } = found
  const after: SourcedFile = { location: { side: "after", path: change.after }, source }

  return change.before === null ? [after] : [{ location: { side: "before", path: change.before }, source }, after]
}

const changedFiles = (subject: Subject, drafts: ReadonlyArray<FindingDraft>): ReadonlyArray<SourcedFile> => {
  if (subject.kind === "paths") return []

  const changes = changesByAfter(subject)

  return [...new Set(drafts.map(({ location }) => location.path))].flatMap((path) => changedSides(changes.get(path)))
}

export const neededFiles = (subject: Subject, drafts: ReadonlyArray<FindingDraft>): ReadonlyArray<FileNeed> => {
  const needs = new Map<string, { readonly location: FileLocation; readonly sources: Array<string> }>()

  for (const { location, source } of [...drafts, ...changedFiles(subject, drafts)]) {
    const need = needs.get(keyOf(location)) ?? { location, sources: [] }
    needs.set(keyOf(location), need)
    need.sources.push(source)
  }

  return [...needs]
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(([, { location, sources }]) => ({ location, file: joinPath(rootOf(subject, location.side), location.path), sources }))
}

type ReadSnapshot = (location: FileLocation, source: string) => Result.Result<Snapshot, ReadonlyArray<string>>

const snapshotReader = (loaded: ReadonlyArray<LoadedFile>): ReadSnapshot => {
  const snapshots = new Map(loaded.map(({ location, contents }) => [keyOf(location), { path: location.path, contents }]))

  return (location, source) =>
    Result.fromNullishOr(snapshots.get(keyOf(location)), () => [`${source}: ${location.path}のスナップショットがありません`])
}

const singleDraft = (draft: FindingDraft, read: ReadSnapshot): Result.Result<DocumentedDraft<SingleDocument>, ReadonlyArray<string>> =>
  Result.map(read(draft.location, draft.source), (current) => ({ ...draft, document: { kind: "single", current } }))

const comparedDraft = (
  draft: FindingDraft,
  { change, source }: SourcedChange,
  read: ReadSnapshot
): Result.Result<DocumentedDraft, ReadonlyArray<string>> =>
  Result.gen(function* () {
    const current = yield* read(draft.location, draft.source)

    if (change.status === "added") return { ...draft, document: { kind: "compared", status: change.status, before: null, current } }

    const before = yield* read({ side: "before", path: change.before }, source)

    return { ...draft, document: { kind: "compared", status: change.status, before, current } }
  })

export const withDocuments = (
  subject: Subject,
  drafts: ReadonlyArray<FindingDraft>,
  loaded: ReadonlyArray<LoadedFile>
): Result.Result<ReviewedSubject, ReadonlyArray<string>> => {
  const read = snapshotReader(loaded)

  if (subject.kind === "paths") {
    return Result.map(Result.all(drafts.map((draft) => singleDraft(draft, read))), (findings) => ({ ...subject, findings }))
  }

  const changes = changesByAfter(subject)

  const documented = drafts.map((draft): Result.Result<DocumentedDraft, ReadonlyArray<string>> => {
    const found = changes.get(draft.location.path)

    return found === undefined ? singleDraft(draft, read) : comparedDraft(draft, found, read)
  })

  return Result.map(Result.all(documented), (findings) => ({ ...subject, findings }))
}

export interface AssembleCriterion {
  readonly rule: Rule
  readonly document: CriterionDocument
  readonly completed: boolean
}

export const guidBytesFor = (findings: number): number => UUID_BYTES * (findings + 1)

interface AssembleInput {
  readonly tool: Tool
  readonly startTime: string
  readonly endTime: string
  readonly criteria?: ReadonlyArray<AssembleCriterion>
  readonly subject: ReviewedSubject
  readonly guidBytes: ReadonlyArray<number>
  readonly files: ReadonlyArray<string>
}

const criteriaFields = (criteria: ReadonlyArray<AssembleCriterion> | undefined) => {
  if (criteria === undefined) {
    return { successful: true, rules: [] }
  }

  const unfinished = criteria.flatMap((item) => (item.completed ? [] : [item.rule.id]))

  return {
    successful: unfinished.length === 0,
    rules: criteria.map(({ rule }) => rule),
    criteria: {
      folder: "",
      documents: criteria.map(({ document }) => document),
      unfinished
    }
  }
}

const toFinding = <D extends ReviewedDocument>(draft: DocumentedDraft<D>, guid = ""): Finding<D> => ({
  guid,
  ...(draft.ruleId === undefined ? {} : { ruleId: draft.ruleId }),
  level: draft.level,
  message: draft.message,
  document: draft.document,
  region: draft.region,
  ...(draft.fix === undefined ? {} : { fix: draft.fix }),
  replies: []
})

export const assemble = ({
  tool,
  startTime,
  endTime,
  criteria,
  subject,
  guidBytes,
  files
}: AssembleInput): Result.Result<ReviewRun, RunProblems> => {
  const [runGuid = "", ...guids] = uuidsFromBytes(guidBytes, subject.findings.length + 1)
  const record = { guid: runGuid, tool, startTime, endTime, ...criteriaFields(criteria) }

  if (subject.kind === "paths") {
    return reviewRun({
      ...record,
      kind: "paths",
      findings: subject.findings.map((draft, at) => toFinding(draft, guids[at])),
      targets: subject.targets,
      files: [...new Set(files)].toSorted()
    })
  }

  const { before, after, changes } = subject.spec

  return reviewRun({
    ...record,
    kind: "diff",
    findings: subject.findings.map((draft, at) => toFinding(draft, guids[at])),
    diff: { before, after, changes: sortChanges(changes) }
  })
}
