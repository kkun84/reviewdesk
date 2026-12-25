import type { Html } from "effect/ui/html"
import type { Renderer } from "effect/ui"
import { Reason } from "./parts.ts"
import type { Texts } from "./texts.ts"
import { FileProblem, FilePurpose } from "./viewer-files.ts"
import { ViewerMessage } from "./viewer-model.ts"

type H = Html.H<typeof ViewerMessage.Type>

const ACCEPTED = ".sarif,.json"

export const FileButton = (
  h: H,
  label: string,
  purpose: typeof FilePurpose.Type,
  primary: boolean,
  ref: Renderer.Ref<HTMLInputElement> | null = null
) => {
  const input = h.input
    .class("visually-hidden")
    .attrs({ type: "file", accept: ACCEPTED })
    .value("")
    .on("change", ({ files }) => ViewerMessage.ChoseFiles({ files, purpose }))

  return h.label.class("file-button", primary && "primary").children(label, ref === null ? input : input.ref(ref))
}

export const dropFiles = ({ files }: { readonly files: ReadonlyArray<File> }) => ViewerMessage.ChoseFiles({ files, purpose: "open" })

export const DROP_TARGET = { accepts: ["Files"], dropEffect: "copy" } as const

export const FileProblemAlert = (h: H, texts: Texts, problem: FileProblem) =>
  h.p
    .class("notice")
    .attr("role", "alert")
    .children(
      FileProblem.match(problem, {
        Several: ({ count }) => [texts.problem.Several(count)],
        TooLarge: ({ name }) => [texts.problem.TooLarge(name)],
        Unreadable: ({ name }) => [texts.problem.Unreadable(name)],
        NotUtf8: ({ name }) => [texts.problem.NotUtf8(name)],
        Invalid: ({ name, reason }) => [texts.problem.Invalid(name), Reason(h, reason)],
        NotImported: ({ name, reason }) => [texts.problem.NotImported(name), Reason(h, reason)]
      })
    )
