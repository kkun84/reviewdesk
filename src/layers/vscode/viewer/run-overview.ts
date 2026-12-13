import * as vscode from "vscode"
import { fencedBlock, inlineText, table } from "../../../core/markdown.ts"
import type { DiffBaseline, DiffState, DiffStatus, ReviewKind, ReviewRun, Target } from "../../../core/review-run.ts"
import { runIdTime } from "../../../core/run-id.ts"
import { runOverview, type Duration, type RunOverview, type ScopeOverview } from "../../../core/run-overview.ts"
import { localTimeLabel, type FileFindings } from "../../../core/run-view.ts"
import type { RunEntry } from "../../../services/history.ts"
import { artifactLocation, overviewLink, pairLocations, type FileLocation, type RunRef } from "./document-uri.ts"

export const kindLabel = (kind: ReviewKind): string => ({ paths: vscode.l10n.t("Files"), diff: vscode.l10n.t("Diff") })[kind]

const timeLabel = (time: string): string => {
  const parsed = new Date(time)

  return Number.isNaN(parsed.getTime()) ? time : localTimeLabel(parsed)
}

export const startLabel = (entry: RunEntry): string => {
  if (entry.status === "complete") return timeLabel(entry.run.startTime)

  const time = runIdTime(entry.id)

  return time === undefined ? entry.id : localTimeLabel(time)
}

export const overviewTitle = (entry: RunEntry): string => vscode.l10n.t("Review {0}", startLabel(entry))

const fact = (label: string, value: string): string => `- **${inlineText(label)}**: ${value}`

const durationLabel = ({ hours, minutes, seconds }: Duration): string => {
  if (hours > 0) return vscode.l10n.t("{0} h {1} min {2} s", hours, minutes, seconds)

  return minutes > 0 ? vscode.l10n.t("{0} min {1} s", minutes, seconds) : vscode.l10n.t("{0} s", seconds)
}

const facts = (overview: RunOverview, file: string): ReadonlyArray<string> => [
  fact(vscode.l10n.t("Kind"), inlineText(kindLabel(overview.kind))),
  fact(vscode.l10n.t("Status"), inlineText(overview.successful ? vscode.l10n.t("Finished") : vscode.l10n.t("Stopped"))),
  fact(vscode.l10n.t("Started"), inlineText(timeLabel(overview.startTime))),
  fact(vscode.l10n.t("Ended"), inlineText(timeLabel(overview.endTime))),
  ...(overview.duration === undefined ? [] : [fact(vscode.l10n.t("Duration"), inlineText(durationLabel(overview.duration)))]),
  fact(vscode.l10n.t("Tool"), inlineText(`${overview.tool.name} ${overview.tool.version}`)),
  fact(vscode.l10n.t("Result file"), inlineText(file))
]

const targetLabel = (target: Target): string => {
  if (target.path === "") return "."

  return target.directory ? `${target.path}/` : target.path
}

const statusLabel = (status: DiffStatus): string =>
  ({
    added: vscode.l10n.t("Added"),
    modified: vscode.l10n.t("Modified"),
    renamed: vscode.l10n.t("Renamed"),
    copied: vscode.l10n.t("Copied"),
    deleted: vscode.l10n.t("Deleted")
  })[status]

type StateField = (state: DiffBaseline | DiffState) => string | undefined

const STATE_FIELDS: ReadonlyArray<readonly [label: () => string, value: StateField]> = [
  [() => vscode.l10n.t("Name"), (state) => state.label],
  [() => vscode.l10n.t("Revision"), (state) => state.revision?.revisionId],
  [() => vscode.l10n.t("Branch"), (state) => state.revision?.branch],
  [() => vscode.l10n.t("Repository"), (state) => state.revision?.repositoryUri],
  [
    () => vscode.l10n.t("Working tree"),
    (state) => ("workingTree" in state ? targetLabel({ path: state.workingTree, directory: true }) : undefined)
  ]
]

const comparedStates = (before: DiffBaseline, after: DiffState): string =>
  table(
    ["", inlineText(vscode.l10n.t("Before")), inlineText(vscode.l10n.t("After"))],
    STATE_FIELDS.flatMap(([label, value]) => {
      const sides = [value(before), value(after)]

      return sides.every((side) => side === undefined)
        ? []
        : [[`**${inlineText(label())}**`, ...sides.map((side) => inlineText(side ?? ""))]]
    })
  )

const scopeSection = (scope: ScopeOverview): ReadonlyArray<string> =>
  scope.kind === "paths"
    ? [
        `## ${inlineText(vscode.l10n.t("Reviewed targets"))}`,
        scope.targets.map((target) => `- ${inlineText(targetLabel(target))}`).join("\n")
      ]
    : [`## ${inlineText(vscode.l10n.t("Compared states"))}`, comparedStates(scope.before, scope.after)]

const findingsSection = (overview: RunOverview): ReadonlyArray<string> => [
  `## ${inlineText(vscode.l10n.t("Findings"))}`,
  inlineText(
    vscode.l10n.t(
      "{0} findings / {1} files (errors {2}, warnings {3}, notes {4})",
      overview.findings,
      overview.files.length,
      overview.levels.error,
      overview.levels.warning,
      overview.levels.note
    )
  )
]

const locationOf = (run: ReviewRun, file: FileFindings): FileLocation | undefined => {
  const pair = file.pair === undefined || run.kind !== "diff" ? undefined : run.diff.pairs[file.pair]

  if (pair !== undefined) {
    const { before, after } = pairLocations(run, pair)

    return pair.after === null ? before : after
  }

  return file.artifact === undefined ? undefined : artifactLocation(run, file.artifact)
}

const firstLine = (file: FileFindings): number | undefined =>
  file.findings.length === 0 ? undefined : Math.min(...file.findings.map((finding) => finding.region.startLine))

const fileCell = (run: ReviewRun, file: FileFindings): string => {
  const label = inlineText(file.from === undefined ? file.path : `${file.path} ← ${file.from}`)
  const location = locationOf(run, file)

  return location === undefined ? label : `[${label}](${overviewLink(location, firstLine(file))})`
}

const filesSection = (overview: RunOverview, run: ReviewRun): ReadonlyArray<string> => {
  if (overview.files.length === 0) return []

  const withChange = overview.kind === "diff"
  const header = [vscode.l10n.t("File"), ...(withChange ? [vscode.l10n.t("Change")] : []), vscode.l10n.t("Findings")]

  return [
    `## ${inlineText(vscode.l10n.t("Files with findings"))}`,
    table(
      header.map((cell) => inlineText(cell)),
      overview.files.map((file) => [
        fileCell(run, file),
        ...(withChange ? [file.status === undefined ? "" : inlineText(statusLabel(file.status))] : []),
        String(file.findings.length)
      ])
    )
  ]
}

const criteriaSection = (overview: RunOverview): ReadonlyArray<string> => [
  `## ${inlineText(vscode.l10n.t("Criteria"))}`,
  table(
    [vscode.l10n.t("Criterion"), "ID", vscode.l10n.t("Findings"), vscode.l10n.t("Status")].map((header) => inlineText(header)),
    overview.criteria.map((criterion) => [
      inlineText(criterion.title),
      inlineText(criterion.id),
      String(criterion.findings),
      inlineText(criterion.completed ? vscode.l10n.t("Finished") : vscode.l10n.t("Not finished"))
    ])
  )
]

const completeOverview = (run: ReviewRun, file: string): ReadonlyArray<string> => {
  const overview = runOverview(run)

  return [
    `# ${inlineText(overview.subject)}`,
    facts(overview, file).join("\n"),
    ...scopeSection(overview.scope),
    ...findingsSection(overview),
    ...filesSection(overview, run),
    ...criteriaSection(overview)
  ]
}

const invalidOverview = (entry: Extract<RunEntry, { status: "invalid" }>): ReadonlyArray<string> => [
  `# ${inlineText(vscode.l10n.t("Review {0} could not be loaded", startLabel(entry)))}`,
  fact(vscode.l10n.t("Result file"), inlineText(entry.file)),
  `## ${inlineText(vscode.l10n.t("Reason"))}`,
  fencedBlock(entry.reason, "text")
]

const missingOverview = (ref: RunRef): ReadonlyArray<string> => [
  `# ${inlineText(vscode.l10n.t("This review is no longer in the history"))}`,
  fact("ID", inlineText(ref.id))
]

const blocksOf = (ref: RunRef, entry: RunEntry | undefined): ReadonlyArray<string> => {
  if (entry === undefined) return missingOverview(ref)

  return entry.status === "complete" ? completeOverview(entry.run, entry.file) : invalidOverview(entry)
}

export const overviewMarkdown = (ref: RunRef, entry: RunEntry | undefined): string => `${blocksOf(ref, entry).join("\n\n")}\n`
