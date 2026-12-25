import { isAbsolutePath, joinPath } from "./paths.ts"
import { workspaceFileOf } from "./replies.ts"
import { criteriaOf, criterionOf, type Artifact, type Criterion, type DiffPair, type DiffSide, type ReviewRun } from "./review-run.ts"
import { artifactContents, pairView } from "./run-view.ts"

export const DOCUMENT_SCHEME = "reviewdesk"

type Segment = DiffSide | "files" | "criteria"

const SEGMENTS: ReadonlyArray<string> = ["files", "before", "after", "criteria"] satisfies ReadonlyArray<Segment>

const isSegment = (name: string): name is Segment => SEGMENTS.includes(name)

export interface FileLocation {
  readonly segment: Segment
  readonly path: string
}

export type DocumentRef =
  | { readonly kind: "root"; readonly source: string }
  | ({ readonly kind: "file"; readonly source: string } & FileLocation)

const encoder = new TextEncoder()

const decoder = new TextDecoder()

const HEX_BYTES = /^(?:[0-9a-f]{2})+$/u

export const documentAuthority = (source: string): string =>
  Array.from(encoder.encode(source), (byte) => byte.toString(16).padStart(2, "0")).join("")

const sourceOf = (authority: string): string | undefined =>
  HEX_BYTES.test(authority) ? decoder.decode(Uint8Array.from(authority.matchAll(/../gu), ([pair]) => Number.parseInt(pair, 16))) : undefined

export const documentPath = ({ segment, path }: FileLocation): string => `/${segment}/${path}`

export const documentRef = (authority: string, path: string): DocumentRef | undefined => {
  const source = sourceOf(authority)
  const [first, ...rest] = path.split("/").slice(1)

  if (source === undefined) return undefined

  if (first === undefined || first === "") return { kind: "root", source }

  return isSegment(first) ? { kind: "file", source, segment: first, path: rest.join("/") } : undefined
}

const locationOf = ({ side, path }: Artifact): FileLocation => ({ segment: side ?? "files", path })

export const artifactLocation = (run: ReviewRun, at: number): FileLocation | undefined => {
  const artifact = run.artifacts[at]

  return artifact === undefined ? undefined : locationOf(artifact)
}

interface PairLocations {
  readonly before: FileLocation
  readonly after: FileLocation
}

export const pairLocations = (run: ReviewRun, pair: DiffPair): PairLocations => {
  const { before, after } = pairView(run, pair)

  return { before: { segment: "before", path: before.path }, after: { segment: "after", path: after.path } }
}

const emptyLocations = (run: ReviewRun): ReadonlyArray<FileLocation> =>
  run.kind === "diff" ? run.diff.pairs.flatMap((pair) => (pair.before === null ? [pairLocations(run, pair).before] : [])) : []

const locationIndexCache = new WeakMap<ReviewRun, ReadonlyMap<string, number>>()

const locationIndexOf = (run: ReviewRun): ReadonlyMap<string, number> => {
  const cached = locationIndexCache.get(run)

  if (cached !== undefined) return cached

  const index = new Map<string, number>()

  for (const [at, artifact] of run.artifacts.entries()) {
    const key = documentPath(locationOf(artifact))

    if (!index.has(key)) index.set(key, at)
  }

  locationIndexCache.set(run, index)

  return index
}

export const resolveLocation = (run: ReviewRun, location: FileLocation): number | null | undefined => {
  const wanted = documentPath(location)
  const at = locationIndexOf(run).get(wanted)

  if (at !== undefined) return at

  return emptyLocations(run).some((side) => documentPath(side) === wanted) ? null : undefined
}

export const workspacePathOf = (run: ReviewRun, location: FileLocation): string | undefined => {
  if (location.segment === "criteria") {
    return run.criteria === undefined || isAbsolutePath(location.path) || resolveCriterion(run, location) === undefined
      ? undefined
      : joinPath(run.criteria.folder, location.path)
  }

  return location.segment === "files" || location.segment === "after" ? workspaceFileOf(run, location.path) : undefined
}

export const criterionLocation = (ruleId: string): FileLocation => ({ segment: "criteria", path: ruleId })

const resolveCriterion = (run: ReviewRun, location: FileLocation): Criterion | undefined =>
  location.segment === "criteria" ? criterionOf(run, location.path) : undefined

const documentLocations = (run: ReviewRun): ReadonlyArray<FileLocation> => [
  ...criteriaOf(run).map((criterion) => criterionLocation(criterion.rule.id)),
  ...run.artifacts.map(locationOf),
  ...emptyLocations(run)
]

export type DocumentEntries = ReadonlyMap<string, "file" | "directory">

export const documentEntries = (run: ReviewRun, folder: DocumentRef): DocumentEntries => {
  const prefix = folder.kind === "root" ? "/" : documentPath(folder).replace(/\/?$/u, "/")
  const entries = new Map<string, "file" | "directory">()

  for (const location of documentLocations(run)) {
    const path = documentPath(location)
    const [name = "", ...rest] = path.slice(prefix.length).split("/")

    if (path.startsWith(prefix)) entries.set(name, rest.length === 0 ? "file" : "directory")
  }

  return entries
}

export const documentText = (run: ReviewRun, location: FileLocation): string | undefined => {
  const criterion = resolveCriterion(run, location)

  if (criterion !== undefined) return criterion.document.body

  const at = resolveLocation(run, location)

  return at === undefined ? undefined : artifactContents(run, at)
}
