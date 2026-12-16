import { runOverview } from "../../../../core/run-overview.ts"
import { ColumnHeads, marked } from "../code-view.ts"
import { fileCode, lastLine, lineNumber } from "../file-code.ts"
import { filesWithFindings, Icon, Time, ViewerMessage, type H, type Loaded, type ReviewRun, type Texts } from "../kit.ts"
import { Summary } from "../summary.ts"
import { Avatar } from "../thread-comments.ts"
import { GithubThread } from "./thread.ts"

const EXCERPT_LINES = 4

const Excerpt = (h: H, texts: Texts, run: ReviewRun, index: number, guid: string) => {
  const file = filesWithFindings(run)[index]

  if (file === undefined) return null

  const code = fileCode(run, file)
  const placed = code.placed.find((item) => item.finding.guid === guid)

  if (placed === undefined || placed.outOfRange) return null

  const end = lastLine(placed)
  const lines = code.rows.filter((row) => row.after !== null && row.after <= end && row.after > end - EXCERPT_LINES)

  return h.table
    .class("gh-diff gh-excerpt")
    .attr("aria-label", texts.code)
    .children(
      ColumnHeads(h, [texts.column.line, texts.column.code]),
      h.tbody(
        lines.map((row) =>
          h.tr
            .key(`excerpt-${row.after ?? 0}`)
            .class(`gh-line gh-${row.kind}`)
            .children(
              h.td.class("gh-num").children(lineNumber(row.after)),
              h.td.class("gh-code").children(marked(h, row.text, row.after, [placed]))
            )
        )
      )
    )
}

const ReviewThread = (h: H, texts: Texts, run: ReviewRun, index: number, path: string, loaded: Loaded) => {
  const file = filesWithFindings(run)[index]
  const placed = file === undefined ? [] : fileCode(run, file).placed

  return placed.map((item) =>
    h.div
      .key(item.finding.guid)
      .class("gh-review-thread")
      .children(
        h.div.class("gh-review-thread-head").children(
          h.button
            .class("gh-link-btn")
            .attrs({ type: "button" })
            .on("click", ViewerMessage.ActivatedTreeFile({ index, pinned: true }))
            .children(path)
        ),
        Excerpt(h, texts, run, index, item.finding.guid),
        GithubThread(h, texts, run, item, loaded)
      )
  )
}

export const ConversationTab = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded) => {
  const files = filesWithFindings(run)

  return h.div.class("gh-conversation").children(
    h.section
      .class("gh-timeline-comment")
      .attr("aria-label", texts.github.description)
      .children(
        h.div
          .class("gh-timeline-head")
          .children(
            Avatar(h, run.tool.name, "tool"),
            h.strong(run.tool.name),
            h.span.class("gh-label").children(texts.github.bot),
            " ",
            Time(h, run.endTime)
          ),
        h.div.class("gh-timeline-body").children(Summary(h, texts, run))
      ),
    h.h2.class("gh-section-title").children(texts.github.threadsHeading(run.findings.length)),
    h.div.class("gh-review-threads").children(files.flatMap((file, index) => ReviewThread(h, texts, run, index, file.path, loaded)))
  )
}

export const ChecksTab = (h: H, texts: Texts, run: ReviewRun) => {
  const overview = runOverview(run)

  return h.section
    .class("gh-checks")
    .attr("aria-labelledby", "gh-checks-title")
    .children(
      h.h2.class("gh-section-title").attr("id", "gh-checks-title").children(texts.github.checksHeading(overview.criteria.length)),
      h.ul.class("gh-check-list").children(
        overview.criteria.map((criterion) =>
          h.li
            .key(criterion.id)
            .class("gh-check", criterion.completed ? "gh-check-done" : "gh-check-unfinished")
            .children(
              h.span
                .class("gh-check-icon")
                .attrs({ role: "img", "aria-label": criterion.completed ? texts.github.checkDone : texts.github.checkUnfinished })
                .children(Icon(h, criterion.completed ? "check" : "warning")),
              h.span.class("gh-check-name").children(criterion.title),
              h.span.class("gh-muted").children(criterion.id),
              h.span.class("gh-counter").children(texts.criterionFindings(criterion.findings))
            )
        )
      )
    )
}
