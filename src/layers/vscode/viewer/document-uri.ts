import * as vscode from "vscode"
import type { Criterion, DiffPair, DiffSide, ReviewRun } from "../../../core/review-run.ts"
import { joinPath } from "../../../core/paths.ts"
import { workspaceFileOf } from "../../../core/replies.ts"
import { pairView } from "../../../core/run-view.ts"

export const SCHEME = "swarm-review"

type Segment = DiffSide | "files" | "criteria"

const SEGMENTS: ReadonlyArray<string> = ["files", "before", "after", "criteria"] satisfies ReadonlyArray<Segment>

const isSegment = (name: string): name is Segment => SEGMENTS.includes(name)

interface FileLocation {
  readonly segment: Segment
  readonly path: string
}

export type DocumentRef =
  | { readonly kind: "root"; readonly source: string }
  | ({ readonly kind: "file"; readonly source: string } & FileLocation)

const HEX_BYTES = /^(?:[0-9a-f]{2})+$/u

const encodeSource = (source: string): string =>
  Array.from(new TextEncoder().encode(source), (byte) => byte.toString(16).padStart(2, "0")).join("")

const decodeSource = (authority: string): string | undefined =>
  HEX_BYTES.test(authority)
    ? new TextDecoder().decode(Uint8Array.from(authority.match(/../gu) ?? [], (pair) => Number.parseInt(pair, 16)))
    : undefined

export const fileUri = (source: string, location: FileLocation): vscode.Uri =>
  vscode.Uri.from({ scheme: SCHEME, authority: encodeSource(source), path: `/${location.segment}/${location.path}` })

export const parseDocumentUri = (uri: vscode.Uri): DocumentRef | undefined => {
  const source = uri.scheme === SCHEME ? decodeSource(uri.authority) : undefined
  const [first, ...rest] = uri.path.split("/").slice(1)

  if (source === undefined) return undefined

  if (first === undefined || first === "") return { kind: "root", source }

  return isSegment(first) ? { kind: "file", source, segment: first, path: rest.join("/") } : undefined
}

export const artifactLocation = (run: ReviewRun, at: number): FileLocation | undefined => {
  const artifact = run.artifacts[at]

  return artifact === undefined ? undefined : { segment: artifact.side ?? "files", path: artifact.path }
}

interface PairLocations {
  readonly before: FileLocation
  readonly after: FileLocation
}

export const pairLocations = (run: ReviewRun, pair: DiffPair): PairLocations => {
  const { before, after } = pairView(run, pair)

  return { before: { segment: "before", path: before.path }, after: { segment: "after", path: after.path } }
}

const isEmptySide = (run: ReviewRun, location: FileLocation): boolean => {
  const side = location.segment

  return (
    run.kind === "diff" &&
    (side === "before" || side === "after") &&
    run.diff.pairs.some((pair) => pair[side] === null && pairLocations(run, pair)[side].path === location.path)
  )
}

export const resolveLocation = (run: ReviewRun, location: FileLocation): number | null | undefined => {
  const at = run.artifacts.findIndex((artifact) => (artifact.side ?? "files") === location.segment && artifact.path === location.path)

  if (at !== -1) return at

  return isEmptySide(run, location) ? null : undefined
}

export const workspacePathOf = (run: ReviewRun, location: FileLocation): string | undefined => {
  if (location.segment === "criteria") {
    return resolveCriterion(run, location) === undefined ? undefined : joinPath(run.criteriaFolder, location.path)
  }

  return location.segment === "files" || location.segment === "after" ? workspaceFileOf(run, location.path) : undefined
}

export const criterionLocation = (criterion: Pick<Criterion, "id">): FileLocation => ({ segment: "criteria", path: `${criterion.id}.md` })

export const resolveCriterion = (run: ReviewRun, location: FileLocation): Criterion | undefined =>
  location.segment === "criteria" ? run.criteria.find((criterion) => criterionLocation(criterion).path === location.path) : undefined

export const runLocations = (run: ReviewRun): ReadonlyArray<FileLocation> => [
  ...run.criteria.map((criterion) => criterionLocation(criterion)),
  ...run.artifacts.flatMap((_, at) => {
    const location = artifactLocation(run, at)

    return location === undefined ? [] : [location]
  }),
  ...(run.kind === "diff"
    ? run.diff.pairs.flatMap((pair) => {
        const { before, after } = pairLocations(run, pair)

        return [...(pair.before === null ? [before] : []), ...(pair.after === null ? [after] : [])]
      })
    : [])
]
