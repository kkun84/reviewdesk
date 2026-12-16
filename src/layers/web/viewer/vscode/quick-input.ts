import { filesWithFindings, QuickBox, ViewerMessage, type H, type Loaded, type ReviewRun, type Texts } from "../kit.ts"
import { FileIcon } from "./icon.ts"

const QUICK_KEYS: ReadonlySet<string> = new Set(["Enter", "Escape", "ArrowDown", "ArrowUp"])

export const quickFiles = (run: ReviewRun, text: string): ReadonlyArray<{ readonly index: number; readonly path: string }> => {
  const query = text.split(":")[0]?.trim().toLowerCase() ?? ""

  return filesWithFindings(run).flatMap((file, index) => (file.path.toLowerCase().includes(query) ? [{ index, path: file.path }] : []))
}

export const quickLine = (text: string): number => {
  const body = text.replace(":", "").trim()

  return body === "" ? Number.NaN : Math.trunc(Number(body))
}

export const QuickInput = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded) => {
  const { quick } = loaded.vscode

  if (quick === null) return null

  const files = quick.mode === "file" ? quickFiles(run, quick.text) : []
  const line = quickLine(quick.text)
  const message = Number.isNaN(line) ? texts.vscode.quickLine(lineCount(run, loaded)) : texts.vscode.quickLineGo(line)

  return h.div.class("vs-quick-input").children(
    h.input
      .ref(QuickBox)
      .class("vs-quick-box")
      .attrs({
        type: "text",
        role: "combobox",
        "aria-label": quick.mode === "file" ? texts.vscode.quickFile : texts.vscode.goToLine,
        "aria-expanded": "true",
        "aria-controls": "vs-quick-list",
        "aria-activedescendant": quick.mode === "file" && files.length > 0 ? `vs-quick-${quick.at}` : undefined,
        placeholder: quick.mode === "file" ? texts.vscode.quickFile : ""
      })
      .value(quick.mode === "line" ? `:${quick.text.replace(":", "")}` : quick.text)
      .on("input", ({ value }) => ViewerMessage.UpdatedVscodeQuick({ text: value }))
      .on("keydown", ({ key }) => (QUICK_KEYS.has(key) ? ViewerMessage.PressedVscodeQuickKey({ key }) : undefined), {
        preventDefault: true
      })
      .on("blur", ViewerMessage.ClosedVscodeQuick()),
    h.ul
      .class("vs-quick-list")
      .attrs({ id: "vs-quick-list", role: "listbox" })
      .children(
        quick.mode === "line"
          ? h.li.class("vs-quick-item focused").attrs({ role: "option", "aria-selected": "true" }).children(message)
          : files.length === 0
            ? h.li.class("vs-quick-item").attr("role", "option").children(texts.vscode.quickNoMatch)
            : files.map((file, at) =>
                h.li
                  .key(file.path)
                  .class("vs-quick-item", at === quick.at && "focused")
                  .attrs({ id: `vs-quick-${at}`, role: "option", "aria-selected": at === quick.at ? "true" : "false" })
                  .on("mousedown", ViewerMessage.ChoseVscodeQuick({ at }), { preventDefault: true })
                  .children(
                    FileIcon(h, file.path),
                    h.span.class("vs-quick-label").children(file.path.slice(file.path.lastIndexOf("/") + 1)),
                    h.span.class("vs-quick-description").children(file.path.slice(0, Math.max(0, file.path.lastIndexOf("/"))))
                  )
              )
      )
  )
}

const lineCount = (run: ReviewRun, loaded: Loaded): number => {
  const tab = loaded.vscode.groups[loaded.vscode.group]?.active ?? ""
  const file = filesWithFindings(run)[Number(tab.replace("file-", ""))]
  const artifact = file?.artifact ?? (file?.pair === undefined || run.kind !== "diff" ? undefined : run.diff.pairs[file.pair]?.after)

  return artifact === undefined || artifact === null ? 1 : (run.artifacts[artifact]?.contents.split(/\r\n|\r|\n/u).length ?? 1)
}
