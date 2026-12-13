import { Effect, Schema } from "effect"
import { Command, Component, UiSchema, type View } from "effect/ui"
import { Html, HtmlFiles } from "effect/ui/html"
import { buildTree, type TreeNode } from "../../../core/file-tree.ts"
import type { ReviewRun } from "../../../core/review-run.ts"
import { fileDescription, filesWithFindings, localTimeLabel, subjectLabel, type FileFindings } from "../../../core/run-view.ts"
import { FileCode, PairCode } from "./code-view.ts"
import { parseOnce } from "./parse-once.ts"
import { Language, TEXTS, type Texts } from "./texts.ts"

export const ViewerMessage = UiSchema.TaggedEnum({
  ChoseFiles: { files: Schema.Array(Schema.instanceOf(File)) },
  ReadRun: { name: Schema.String, text: Schema.String },
  FailedReadRun: { name: Schema.String },
  UpdatedPaste: { text: Schema.String },
  SubmittedPaste: {},
  SelectedFile: { index: Schema.Int },
  ClickedCopy: {},
  CopiedSarif: {},
  FailedCopySarif: {},
  ClickedDownload: {},
  ClickedOpenAnother: {}
})

const Problem = UiSchema.TaggedEnum({
  FailedRead: { name: Schema.String },
  Invalid: { reason: Schema.String }
})

const ViewerModel = UiSchema.TaggedEnum({
  Empty: { pasted: Schema.String, problem: Schema.NullOr(Problem) },
  Reading: { name: Schema.String },
  Loaded: {
    name: Schema.String,
    text: Schema.String,
    selected: Schema.NullOr(Schema.Int),
    copy: Schema.Literals(["idle", "copied", "failed"])
  }
})

type Model = typeof ViewerModel.Type

type Loaded = Extract<Model, { readonly _tag: "Loaded" }>

const isEmpty = ViewerModel.is("Empty")

const isLoaded = ViewerModel.is("Loaded")

export const ReadRun = Command.make("swarm-review/ReadRun", { args: { file: Schema.instanceOf(File) }, mode: "switch" }, ({ file }) =>
  Effect.tryPromise({ try: () => file.text(), catch: () => "not read" }).pipe(
    Effect.match({
      onSuccess: (text) => ViewerMessage.ReadRun({ name: file.name, text }),
      onFailure: () => ViewerMessage.FailedReadRun({ name: file.name })
    })
  )
)

export const CopySarif = Command.make("swarm-review/CopySarif", { args: { text: Schema.String } }, ({ text }) =>
  Effect.tryPromise({ try: () => navigator.clipboard.writeText(text), catch: () => "not copied" }).pipe(
    Effect.match({ onSuccess: () => ViewerMessage.CopiedSarif(), onFailure: () => ViewerMessage.FailedCopySarif() })
  )
)

export const DownloadSarif = Command.make(
  "swarm-review/DownloadSarif",
  { args: { name: Schema.String, text: Schema.String } },
  ({ name, text }) => HtmlFiles.download(new File([text], name, { type: "application/sarif+json" })).pipe(Effect.as(Component.noop))
)

const load = (name: string, text: string, pasted: string): Model => {
  const parsed = parseOnce(text)

  if (!parsed.ok) return ViewerModel.Empty({ pasted, problem: Problem.Invalid({ reason: parsed.reason }) })

  return ViewerModel.Loaded({ name, text, selected: filesWithFindings(parsed.run).length > 0 ? 0 : null, copy: "idle" })
}

const onLoaded = (model: Model, change: (loaded: Loaded) => Model): Model => (isLoaded(model) ? change(model) : model)

const Start = (h: Html.H<typeof ViewerMessage.Type>, texts: Texts, model: Extract<Model, { readonly _tag: "Empty" }>) =>
  h.main.class("start").children(
    h.h1(texts.title),
    h.p(texts.intro),
    h.label.class("choose").children(
      texts.chooseFile,
      h.input
        .attrs({ type: "file", accept: ".sarif,.json,application/sarif+json,application/json" })
        .value("")
        .on("change", ({ files }) => ViewerMessage.ChoseFiles({ files }))
    ),
    h.form
      .class("paste")
      .on("submit", ViewerMessage.SubmittedPaste())
      .children(
        h.label(
          texts.pasteLabel,
          h.textarea
            .attrs({ rows: "8", spellcheck: "false" })
            .value(model.pasted)
            .on("input", ({ value }) => ViewerMessage.UpdatedPaste({ text: value }))
        ),
        h.button
          .attrs({ type: "submit" })
          .disabled(model.pasted.trim() === "")
          .children(texts.showPasted)
      ),
    model.problem &&
      h.p
        .attr("role", "alert")
        .children(
          Problem.match(model.problem, { FailedRead: ({ name }) => texts.readFailed(name), Invalid: ({ reason }) => texts.invalid(reason) })
        )
  )

interface FileEntry {
  readonly file: FileFindings
  readonly index: number
}

const Tree = (
  h: Html.H<typeof ViewerMessage.Type>,
  nodes: ReadonlyArray<TreeNode<FileEntry>>,
  selected: number | null
): View.Content<typeof ViewerMessage.Type> =>
  h.ul(
    nodes.map((node) =>
      node.kind === "folder"
        ? h.li
            .key(`folder-${node.name}`)
            .class("folder")
            .children(h.span.class("folder-name").children(node.name), Tree(h, node.children, selected))
        : h.li.key(`file-${node.value.index}`).children(
            h.button
              .attrs({ type: "button" })
              .attr("aria-current", node.value.index === selected ? "true" : "false")
              .on("click", ViewerMessage.SelectedFile({ index: node.value.index }))
              .children(h.span.class("file-name").children(node.name), h.span.class("count").children(fileDescription(node.value.file)))
          )
    )
  )

const CodePane = <M>(h: Html.H<M>, texts: Texts, run: ReviewRun, selected: number | null) => {
  const file = selected === null ? undefined : filesWithFindings(run)[selected]
  const pair = file?.pair === undefined || run.kind !== "diff" ? undefined : run.diff.pairs[file.pair]

  if (file === undefined)
    return h.section
      .class("code-pane")
      .children(h.p.class("hint").children(run.findings.length === 0 ? texts.noFindings : texts.chooseFromList))

  return h.section
    .class("code-pane")
    .children(
      h.h2.class("path").children(file.path, file.from === undefined ? "" : h.span.class("from").children(` ← ${file.from}`)),
      pair === undefined ? (file.artifact === undefined ? null : FileCode(h, texts, run, file.artifact)) : PairCode(h, texts, run, pair)
    )
}

const Summary = (h: Html.H<typeof ViewerMessage.Type>, texts: Texts, run: ReviewRun) =>
  h.section
    .class("summary")
    .children(
      h.p.class("subject").children(subjectLabel(run)),
      h.p
        .class("facts")
        .children(
          [
            localTimeLabel(new Date(run.startTime)),
            texts.kind[run.kind],
            texts.counts(run.findings.length, filesWithFindings(run).length),
            ...(run.successful ? [] : [texts.stopped])
          ].join(" · ")
        ),
      h.details.children(
        h.summary(texts.criteria),
        h.ul(
          run.criteria.map((criterion) =>
            h.li.key(criterion.id).children(criterion.shortDescription, criterion.completed ? "" : ` ${texts.notFinished}`)
          )
        )
      )
    )

const Result = (h: Html.H<typeof ViewerMessage.Type>, texts: Texts, model: Loaded) => {
  const parsed = parseOnce(model.text)

  if (!parsed.ok) return h.p.attr("role", "alert").children(texts.invalid(parsed.reason))

  const { run } = parsed

  return h.div.class("result").children(
    h.header
      .class("toolbar")
      .children(
        h.h1.class("name").children(model.name),
        h.button.attrs({ type: "button" }).on("click", ViewerMessage.ClickedCopy()).children(texts.copy),
        h.button.attrs({ type: "button" }).on("click", ViewerMessage.ClickedDownload()).children(texts.download),
        h.button.attrs({ type: "button" }).on("click", ViewerMessage.ClickedOpenAnother()).children(texts.openAnother),
        model.copy === "copied" && h.span.attr("role", "status").children(texts.copied)
      ),
    model.copy === "failed" &&
      h.div
        .class("copy-failed")
        .children(
          h.p.attr("role", "alert").children(texts.copyFailed),
          h.label(texts.sarifText, h.textarea.attrs({ rows: "6", readonly: "" }).value(model.text))
        ),
    Summary(h, texts, run),
    h.div.class("panes").children(
      h.nav
        .class("files")
        .attr("aria-label", texts.files)
        .children(
          h.h2(texts.files),
          Tree(h, buildTree(filesWithFindings(run).map((file, index) => ({ path: file.path, value: { file, index } }))), model.selected)
        ),
      h.lazy(CodePane, texts, run, model.selected)
    )
  )
}

export const Viewer = Html.component({
  name: "SwarmReviewViewer",
  props: Schema.Struct({ language: Language }),
  model: ViewerModel,
  message: ViewerMessage
}).make({
  init: () => ViewerModel.Empty({ pasted: "", problem: null }),
  update: {
    ChoseFiles: ($, { files }) => {
      const file = files[0]

      return file === undefined ? $.model : $.set(ViewerModel.Reading({ name: file.name })).run(ReadRun.make({ file }))
    },
    ReadRun: (_, { name, text }) => load(name, text, ""),
    FailedReadRun: (_, { name }) => ViewerModel.Empty({ pasted: "", problem: Problem.FailedRead({ name }) }),
    UpdatedPaste: ($, { text }) => (isEmpty($.model) ? { ...$.model, pasted: text } : $.model),
    SubmittedPaste: ($) => (isEmpty($.model) ? load(TEXTS[$.props.language].pastedName, $.model.pasted, $.model.pasted) : $.model),
    SelectedFile: ($, { index }) => onLoaded($.model, (loaded) => ({ ...loaded, selected: index })),
    ClickedCopy: ($) => (isLoaded($.model) ? $.run(CopySarif.make({ text: $.model.text })) : $.model),
    CopiedSarif: ($) => onLoaded($.model, (loaded) => ({ ...loaded, copy: "copied" })),
    FailedCopySarif: ($) => onLoaded($.model, (loaded) => ({ ...loaded, copy: "failed" })),
    ClickedDownload: ($) => (isLoaded($.model) ? $.run(DownloadSarif.make({ name: $.model.name, text: $.model.text })) : $.model),
    ClickedOpenAnother: () => ViewerModel.Empty({ pasted: "", problem: null })
  },
  view: (h, model) => {
    const texts = TEXTS[h.props.language]

    return ViewerModel.match(model, {
      Empty: (empty) => Start(h, texts, empty),
      Reading: ({ name }) => h.main.class("start").children(h.p.attr("role", "status").children(texts.reading(name))),
      Loaded: (loaded) => h.main.children(Result(h, texts, loaded))
    })
  }
})
