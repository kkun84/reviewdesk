import { Effect, Result } from "effect"
import { decodeText, isBinary } from "../core/text.ts"
import { InputFiles, type FileStore } from "./ports.ts"

export type Checked<A> = Result.Result<A, ReadonlyArray<string>>

const errorsOf = <A>(checked: Checked<A>): ReadonlyArray<string> => (Result.isFailure(checked) ? checked.failure : [])

export const both = <A, B>(left: Checked<A>, right: Checked<B>): Checked<readonly [A, B]> =>
  Result.isSuccess(left) && Result.isSuccess(right)
    ? Result.succeed([left.success, right.success])
    : Result.fail([...errorsOf(left), ...errorsOf(right)])

export type FileText =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "missing" }
  | { readonly kind: "binary" }
  | { readonly kind: "undecodable"; readonly detail: string }
  | { readonly kind: "unreadable"; readonly detail: string }

const fileText = (bytes: Uint8Array): FileText =>
  isBinary(bytes)
    ? { kind: "binary" }
    : Result.match(decodeText(bytes), {
        onSuccess: (text): FileText => ({ kind: "text", text }),
        onFailure: (detail): FileText => ({ kind: "undecodable", detail })
      })

export type FileReader = Pick<typeof FileStore.Service, "read" | "exists">

export const readFileText = Effect.fn("readFileText")(
  function* (files: FileReader, path: string) {
    return (yield* files.exists(path)) ? fileText(yield* files.read(path)) : ({ kind: "missing" } satisfies FileText)
  },
  Effect.catchTag("FileAccessFailed", (error) => Effect.succeed<FileText>({ kind: "unreadable", detail: error.detail }))
)

const inputProblem = (file: Exclude<FileText, { readonly kind: "text" }>, label: string): string => {
  if (file.kind === "missing") return `${label}がありません`

  if (file.kind === "binary") return `${label}がバイナリです`

  return file.kind === "undecodable" ? file.detail : `${label}を読み込めません(${file.detail})`
}

export const readInputText = Effect.fn("readInputText")(function* (path: string, label: string) {
  const file = yield* readFileText(yield* InputFiles, path)

  return file.kind === "text" ? Result.succeed(file.text) : Result.fail(`${path}: ${inputProblem(file, label)}`)
})
