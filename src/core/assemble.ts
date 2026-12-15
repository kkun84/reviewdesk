import type { DiffSpec } from "./diff-spec.ts"
import type { FindingDraft } from "./findings.ts"
import { CHANGES_FILE, type Manifest } from "./manifest.ts"
import { joinPath } from "./paths.ts"
import {
  diffPair,
  pairWithAfter,
  sortChanges,
  type DiffInfo,
  type DiffPair,
  type DiffSide,
  type Criterion,
  type Finding,
  type ReviewRun,
  type Target
} from "./review-run.ts"

interface ArtifactLocation {
  readonly side: DiffSide | undefined
  readonly path: string
}

export interface ArtifactNeed {
  readonly location: ArtifactLocation
  readonly file: string
  readonly sources: ReadonlyArray<string>
}

export interface LoadedArtifact extends ArtifactNeed {
  readonly contents: string
}

export interface ArtifactPlan {
  readonly needs: ReadonlyArray<ArtifactNeed>
  readonly findingAt: ReadonlyArray<number>
  readonly pairs: ReadonlyArray<DiffPair>
}

export type Subject =
  | { readonly kind: "paths"; readonly targets: ReadonlyArray<Target> }
  | { readonly kind: "diff"; readonly spec: DiffSpec }

const rootOf = (subject: Subject, side: DiffSide | undefined): string =>
  subject.kind === "diff" && side !== undefined ? subject.spec.folders[side] : ""

const keyOf = (location: ArtifactLocation): string => `${location.side ?? ""}/${location.path}`

export const planArtifacts = (subject: Subject, drafts: ReadonlyArray<FindingDraft>): ArtifactPlan => {
  const changeList = subject.kind === "diff" ? subject.spec.changes : []
  const needs = new Map<string, { readonly location: ArtifactLocation; readonly sources: Array<string> }>()

  const need = (location: ArtifactLocation, source: string): string => {
    const key = keyOf(location)
    const found = needs.get(key) ?? { location, sources: [] }
    found.sources.push(source)
    needs.set(key, found)

    return key
  }

  const changes = new Set<number>()

  const findingKeys = drafts.map((draft) => {
    const key = need(draft.location, draft.source)
    const at = pairWithAfter(changeList, draft.location.path)

    if (at !== undefined) changes.add(at)

    return key
  })

  const changeKeys = [...changes].flatMap((at) => {
    const change = changeList[at]
    const source = `${CHANGES_FILE}: changes[${at}]`

    return change === undefined
      ? []
      : [
          {
            status: change.status,
            before: change.before === null ? null : need({ side: "before", path: change.before }, source),
            after: change.after === null ? null : need({ side: "after", path: change.after }, source)
          }
        ]
  })

  const ordered = [...needs.keys()].toSorted()
  const indexOf = new Map(ordered.map((key, at) => [key, at]))
  const position = (key: string | null): number | null => (key === null ? null : (indexOf.get(key) ?? null))

  return {
    needs: ordered.flatMap((key) => {
      const found = needs.get(key)

      return found === undefined
        ? []
        : [
            {
              location: found.location,
              file: joinPath(rootOf(subject, found.location.side), found.location.path),
              sources: found.sources
            }
          ]
    }),
    findingAt: findingKeys.map((key) => indexOf.get(key) ?? 0),
    pairs: changeKeys
      .flatMap((change) => {
        const pair = diffPair(change.status, position(change.before), position(change.after))

        return pair === undefined ? [] : [pair]
      })
      .toSorted((a, b) => (a.after ?? 0) - (b.after ?? 0))
  }
}

const hex = (bytes: ReadonlyArray<number>): string => bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("")

export const GUID_BYTES = 16

export const guidFromBytes = (bytes: ReadonlyArray<number>): string => {
  const marked = bytes.map((byte, at) => {
    if (at === 6) return (byte & 0x0f) | 0x40

    return at === 8 ? (byte & 0x3f) | 0x80 : byte & 0xff
  })

  return [
    hex(marked.slice(0, 4)),
    hex(marked.slice(4, 6)),
    hex(marked.slice(6, 8)),
    hex(marked.slice(8, 10)),
    hex(marked.slice(10, 16))
  ].join("-")
}

const guidsFromBytes = (bytes: ReadonlyArray<number>, count: number): ReadonlyArray<string> =>
  Array.from({ length: count }, (_, at) => guidFromBytes(bytes.slice(at * GUID_BYTES, (at + 1) * GUID_BYTES)))

interface AssembleInput {
  readonly manifest: Manifest
  readonly criteria: ReadonlyArray<Omit<Criterion, "completed">>
  readonly subject: Subject
  readonly plan: ArtifactPlan
  readonly loaded: ReadonlyArray<LoadedArtifact>
  readonly findings: ReadonlyArray<FindingDraft>
  readonly guidBytes: ReadonlyArray<number>
  readonly endTime: string
  readonly missing: ReadonlyArray<string>
  readonly files: ReadonlyArray<string>
}

const diffInfo = ({ before, after, changes }: DiffSpec, pairs: ReadonlyArray<DiffPair>): DiffInfo => ({
  before,
  after,
  changes: sortChanges(changes),
  pairs
})

export const assemble = ({
  manifest,
  criteria,
  subject,
  plan,
  loaded,
  findings,
  guidBytes,
  endTime,
  missing,
  files
}: AssembleInput): ReviewRun => {
  const guids = guidsFromBytes(guidBytes, findings.length)

  const assembled: ReadonlyArray<Finding> = findings.map((finding, at) => ({
    guid: guids[at] ?? "",
    criterionId: finding.criterionId,
    level: finding.level,
    message: finding.message,
    artifactIndex: plan.findingAt[at] ?? 0,
    region: finding.region,
    ...(finding.fix === undefined ? {} : { fix: finding.fix }),
    replies: []
  }))

  const record = {
    tool: manifest.tool,
    criteriaFolder: manifest.criteriaFolder,
    startTime: manifest.startTime,
    endTime,
    successful: missing.length === 0,
    criteria: criteria.map((criterion) => ({ ...criterion, completed: !missing.includes(criterion.id) })),
    artifacts: loaded.map(({ location, contents }) => ({ side: location.side, path: location.path, contents })),
    findings: assembled
  }

  return subject.kind === "diff"
    ? { ...record, kind: "diff", diff: diffInfo(subject.spec, plan.pairs) }
    : { ...record, kind: "paths", targets: subject.targets, files: [...new Set(files)].toSorted() }
}
