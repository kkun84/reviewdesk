import { isAbsolutePath, joinPath, normalizePath } from "./paths.ts"
import {
  beforeOf,
  criteriaOf,
  criterionOf,
  documentsOf,
  type ComparedDocument,
  type Criterion,
  type DiffSide,
  type ReviewedDocument,
  type ReviewRun
} from "./review-run.ts"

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

export const currentLocation = (run: ReviewRun, { current }: ReviewedDocument): FileLocation => ({
  segment: run.kind === "diff" ? "after" : "files",
  path: current.path
})

export const beforeLocation = ({ before, current }: ComparedDocument): FileLocation => ({
  segment: "before",
  path: (before ?? current).path
})

export const criterionLocation = (ruleId: string): FileLocation => ({ segment: "criteria", path: ruleId })

type LocatedFile =
  | { readonly kind: "current"; readonly document: ReviewedDocument }
  | { readonly kind: "before"; readonly contents: string }

type Located = LocatedFile | { readonly kind: "criterion"; readonly criterion: Criterion }

type LocatedEntry = readonly [path: string, file: LocatedFile]

const emptyBefores = (documents: ReadonlyArray<ReviewedDocument>): ReadonlyArray<LocatedEntry> =>
  documents.flatMap((document) =>
    document.kind === "compared" && document.before === null
      ? [[documentPath(beforeLocation(document)), { kind: "before", contents: "" }] as const]
      : []
  )

const storedBefores = (documents: ReadonlyArray<ReviewedDocument>): ReadonlyArray<LocatedEntry> =>
  documents.flatMap((document) => {
    const before = beforeOf(document)

    return before === null
      ? []
      : [[documentPath({ segment: "before", path: before.path }), { kind: "before", contents: before.contents }] as const]
  })

const locatedFiles = new WeakMap<ReviewRun, ReadonlyMap<string, LocatedFile>>()

const filesOf = (run: ReviewRun): ReadonlyMap<string, LocatedFile> => {
  const cached = locatedFiles.get(run)

  if (cached !== undefined) return cached

  const documents = [...documentsOf(run).values()]

  const files = new Map<string, LocatedFile>([
    ...documents.map((document) => [documentPath(currentLocation(run, document)), { kind: "current", document }] as const),
    ...emptyBefores(documents),
    ...storedBefores(documents)
  ])

  locatedFiles.set(run, files)

  return files
}

export const resolveLocation = (run: ReviewRun, location: FileLocation): Located | undefined => {
  if (location.segment !== "criteria") return filesOf(run).get(documentPath(location))

  const criterion = criterionOf(run, location.path)

  return criterion === undefined ? undefined : { kind: "criterion", criterion }
}

export const workspaceFileOf = (run: ReviewRun, path: string): string | undefined => {
  if (run.kind === "paths") return path

  const folder = run.diff.after.folder

  return folder === undefined ? undefined : normalizePath(joinPath(folder, path))
}

export const workspacePathOf = (run: ReviewRun, location: FileLocation): string | undefined => {
  if (location.segment === "criteria") {
    return run.criteria === undefined || isAbsolutePath(location.path) || resolveLocation(run, location) === undefined
      ? undefined
      : joinPath(run.criteria.folder, location.path)
  }

  return location.segment === "files" || location.segment === "after" ? workspaceFileOf(run, location.path) : undefined
}

const documentPaths = (run: ReviewRun): ReadonlyArray<string> => [
  ...criteriaOf(run).map((criterion) => documentPath(criterionLocation(criterion.rule.id))),
  ...filesOf(run).keys()
]

export type DocumentEntries = ReadonlyMap<string, "file" | "directory">

export const documentEntries = (run: ReviewRun, folder: DocumentRef): DocumentEntries => {
  const prefix = folder.kind === "root" ? "/" : documentPath(folder).replace(/\/?$/u, "/")
  const entries = new Map<string, "file" | "directory">()

  for (const path of documentPaths(run)) {
    const [name = "", ...rest] = path.slice(prefix.length).split("/")

    if (path.startsWith(prefix)) entries.set(name, rest.length === 0 ? "file" : "directory")
  }

  return entries
}

export const documentText = (run: ReviewRun, location: FileLocation): string | undefined => {
  const located = resolveLocation(run, location)

  if (located?.kind === "criterion") return located.criterion.document.body

  return located?.kind === "current" ? located.document.current.contents : located?.contents
}
