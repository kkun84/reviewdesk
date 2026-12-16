import { openCount } from "../../../../core/replies.ts"
import type { DiffBaseline, DiffState } from "../../../../core/review-run.ts"
import { runOverview, type RunOverview } from "../../../../core/run-overview.ts"
import { ViewerMessage, type H, type ReviewRun, type Texts } from "../kit.ts"
import { criterionTab, fileTab } from "./state.ts"

const pad = (value: number): string => String(value).padStart(2, "0")

const timeLabel = (time: string): string => {
  const date = new Date(time)

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const Link = (h: H, label: string, message: ReturnType<typeof ViewerMessage.OpenedVscodeTab>) =>
  h.button.class("vs-webview-link").attrs({ type: "button" }).on("click", message).children(label)

const Facts = (h: H, texts: Texts, overview: RunOverview) => {
  const o = texts.vscode.overview

  const facts: ReadonlyArray<readonly [string, string]> = [
    [o.kind, o.kinds[overview.kind]],
    [o.status, overview.successful ? o.finished : o.stopped],
    [o.started, timeLabel(overview.startTime)],
    [o.ended, timeLabel(overview.endTime)],
    ...(overview.duration === undefined
      ? []
      : [[o.duration, o.seconds(overview.duration.hours, overview.duration.minutes, overview.duration.seconds)] as const]),
    [o.tool, `${overview.tool.name} ${overview.tool.version}`]
  ]

  return h.dl(facts.flatMap(([label, value]) => [h.dt.key(`${label}-t`).children(label), h.dd.key(`${label}-d`).children(value)]))
}

const stateRows = (texts: Texts, before: DiffBaseline, after: DiffState): ReadonlyArray<readonly [string, string, string]> => {
  const o = texts.vscode.overview

  const fields: ReadonlyArray<readonly [string, (state: DiffBaseline | DiffState) => string | undefined]> = [
    [o.name, (state) => state.label],
    [o.revision, (state) => state.revision?.revisionId],
    [o.branch, (state) => state.revision?.branch],
    [o.repository, (state) => state.revision?.repositoryUri],
    [o.workingTree, (state) => ("workingTree" in state ? `${state.workingTree === "" ? "." : state.workingTree}/` : undefined)]
  ]

  return fields.flatMap(([label, value]) =>
    value(before) === undefined && value(after) === undefined ? [] : [[label, value(before) ?? "", value(after) ?? ""] as const]
  )
}

const Scope = (h: H, texts: Texts, overview: RunOverview) => {
  const o = texts.vscode.overview
  const { scope } = overview

  if (scope.kind === "paths") {
    return [
      h.h2.key("scope").children(o.targets),
      h.ul
        .key("targets")
        .children(scope.targets.map((target) => h.li.key(target.path).children(target.directory ? `${target.path || "."}/` : target.path)))
    ]
  }

  return [
    h.h2.key("scope").children(o.states),
    h.table
      .key("states")
      .children(
        h.thead(h.tr(h.td(), h.th.attr("scope", "col").children(o.before), h.th.attr("scope", "col").children(o.after))),
        h.tbody(
          stateRows(texts, scope.before, scope.after).map(([label, before, after]) =>
            h.tr.key(label).children(h.th.attr("scope", "row").children(label), h.td(before), h.td(after))
          )
        )
      )
  ]
}

const Reviewed = (h: H, texts: Texts, overview: RunOverview) => {
  const o = texts.vscode.overview
  const clean = overview.reviewed.filter((file) => file.findings === 0).length

  return [
    h.h2.key("reviewed").children(o.reviewed),
    h.p.key("reviewed-count").children(o.reviewedCount(overview.reviewed.length, overview.reviewed.length - clean, clean)),
    h.table
      .key("reviewed-table")
      .children(
        h.thead(
          h.tr(
            h.th.attr("scope", "col").children(o.file),
            overview.kind === "diff" ? h.th.attr("scope", "col").children(o.change) : null,
            h.th.attr("scope", "col").children(o.findings)
          )
        ),
        h.tbody(
          overview.reviewed.map((file) =>
            h.tr
              .key(file.path)
              .children(
                h.td(
                  file.file === undefined
                    ? file.path
                    : Link(
                        h,
                        file.from === undefined ? file.path : `${file.path} ← ${file.from}`,
                        ViewerMessage.OpenedVscodeTab({ tab: fileTab(file.file), pinned: true })
                      )
                ),
                overview.kind === "diff" ? h.td(file.status === undefined ? "" : o.statuses[file.status]) : null,
                h.td(file.findings === 0 ? h.span.class("clean").children(`✓ ${o.noFindings}`) : String(file.findings))
              )
          )
        )
      )
  ]
}

const Criteria = (h: H, texts: Texts, overview: RunOverview) => {
  const o = texts.vscode.overview

  return [
    h.h2.key("criteria").children(o.criteria),
    h.table
      .key("criteria-table")
      .children(
        h.thead(h.tr([o.criterion, "ID", o.findings, o.status].map((label) => h.th.key(label).attr("scope", "col").children(label)))),
        h.tbody(
          overview.criteria.map((criterion) =>
            h.tr
              .key(criterion.id)
              .children(
                h.td(Link(h, criterion.title, ViewerMessage.OpenedVscodeTab({ tab: criterionTab(criterion.id), pinned: true }))),
                h.td(criterion.id),
                h.td(String(criterion.findings)),
                h.td(criterion.completed ? o.finished : o.notFinished)
              )
          )
        )
      )
  ]
}

export const Overview = (h: H, texts: Texts, run: ReviewRun) => {
  const overview = runOverview(run)
  const o = texts.vscode.overview

  return h.article
    .class("vs-webview")
    .children(
      h.h1(overview.subject),
      overview.successful ? null : h.p.class("warn").children(texts.stopped),
      Facts(h, texts, overview),
      Scope(h, texts, overview),
      h.h2(o.findings),
      overview.findings === 0
        ? h.p(o.noFindings)
        : [
            h.p.key("need").children(h.strong(texts.needAction(openCount(run)))),
            h.p.key("counts").children(`${texts.counts(overview.findings, overview.files.length)}(${texts.levels(overview.levels)})`)
          ],
      Reviewed(h, texts, overview),
      Criteria(h, texts, overview)
    )
}
