import * as vscode from "vscode"
import { relativeLink } from "../../../core/markdown.ts"
import type { DiffPair, DiffSide, ReviewRun } from "../../../core/review-run.ts"
import { pairView } from "../../../core/run-view.ts"

export const SCHEME = "swarm-review"

export interface RunRef {
  readonly folder: string
  readonly id: string
}

export type Segment = DiffSide | "files"

const SEGMENTS: ReadonlyArray<string> = ["files", "before", "after"] satisfies ReadonlyArray<Segment>

const isSegment = (name: string): name is Segment => SEGMENTS.includes(name)

export interface FileLocation {
  readonly segment: Segment
  readonly path: string
}

export type DocumentRef =
  | { readonly kind: "folder"; readonly folder: string }
  | (RunRef & { readonly kind: "run" })
  | (RunRef & { readonly kind: "overview" })
  | (RunRef & { readonly kind: "file" } & FileLocation)

const HEX_BYTES = /^(?:[0-9a-f]{2})+$/u

const encodeFolder = (folder: string): string =>
  Array.from(new TextEncoder().encode(folder), (byte) => byte.toString(16).padStart(2, "0")).join("")

const decodeFolder = (authority: string): string | undefined =>
  HEX_BYTES.test(authority)
    ? new TextDecoder().decode(Uint8Array.from(authority.match(/../gu) ?? [], (pair) => Number.parseInt(pair, 16)))
    : undefined

const documentUri = (run: RunRef, segments: ReadonlyArray<string>): vscode.Uri =>
  vscode.Uri.from({ scheme: SCHEME, authority: encodeFolder(run.folder), path: `/${[run.id, ...segments].join("/")}` })

export const overviewUri = (run: RunRef, title: string): vscode.Uri => documentUri(run, [`${title}.md`])

export const fileUri = (run: RunRef, location: FileLocation): vscode.Uri => documentUri(run, [location.segment, location.path])

export const overviewLink = (location: FileLocation, line: number | undefined): string =>
  relativeLink([location.segment, ...location.path.split("/")], line === undefined ? undefined : `L${line}`)

export const parseDocumentUri = (uri: vscode.Uri): DocumentRef | undefined => {
  const folder = uri.scheme === SCHEME ? decodeFolder(uri.authority) : undefined
  const [id, second, ...rest] = uri.path.split("/").slice(1)

  if (folder === undefined) return undefined

  if (id === undefined || id === "") return { kind: "folder", folder }

  if (second === undefined || second === "") return { kind: "run", folder, id }

  if (rest.length === 0 && !isSegment(second)) return { kind: "overview", folder, id }

  return isSegment(second) ? { kind: "file", folder, id, segment: second, path: rest.join("/") } : undefined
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

const isEmptySide = (run: ReviewRun, location: FileLocation): boolean =>
  run.kind === "diff" &&
  run.diff.pairs.some((pair) => {
    const side = location.segment === "before" ? "before" : "after"

    return location.segment !== "files" && pair[side] === null && pairLocations(run, pair)[side].path === location.path
  })

export const resolveLocation = (run: ReviewRun, location: FileLocation): number | null | undefined => {
  const at = run.artifacts.findIndex((artifact) => (artifact.side ?? "files") === location.segment && artifact.path === location.path)

  if (at !== -1) return at

  return isEmptySide(run, location) ? null : undefined
}

export const runLocations = (run: ReviewRun): ReadonlyArray<FileLocation> => [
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
