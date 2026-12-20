import { Effect, Result, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { isResultFile, RESULT_EXTENSION, type ReviewRun } from "../../../core/review-run.ts"
import { decodeText } from "../../../core/text.ts"

export const FilePurpose = Schema.Literals(["open", "import"])

export const FileProblem = UiSchema.TaggedEnum({
  Several: { count: Schema.Int },
  TooLarge: { name: Schema.String },
  Unreadable: { name: Schema.String },
  NotUtf8: { name: Schema.String },
  Invalid: { name: Schema.String, reason: Schema.String },
  NotImported: { name: Schema.String, reason: Schema.String }
})

export type FileProblem = typeof FileProblem.Type

export const Notice = UiSchema.TaggedEnum({
  Downloaded: { name: Schema.String },
  Imported: { name: Schema.String, added: Schema.Int }
})

export const Discarding = Schema.Struct({ name: Schema.String, text: Schema.String })

export const MAX_FILE_BYTES = 32 * 1024 * 1024

export const chosenFile = (files: ReadonlyArray<File>): Result.Result<File | undefined, FileProblem> => {
  const [file, ...rest] = files

  if (rest.length > 0) return Result.fail(FileProblem.Several({ count: files.length }))

  if (file !== undefined && file.size > MAX_FILE_BYTES) return Result.fail(FileProblem.TooLarge({ name: file.name }))

  return Result.succeed(file)
}

export const readResultText = (file: File): Effect.Effect<string, FileProblem> =>
  Effect.tryPromise({ try: () => file.arrayBuffer(), catch: () => FileProblem.Unreadable({ name: file.name }) }).pipe(
    Effect.flatMap((buffer) =>
      Result.match(decodeText(new Uint8Array(buffer)), {
        onFailure: () => Effect.fail(FileProblem.NotUtf8({ name: file.name })),
        onSuccess: (text) => Effect.succeed(text)
      })
    )
  )

export const resultFileOf = (text: string, name: string): File => new File([text], name, { type: "application/sarif+json" })

export const defaultFileName = (run: ReviewRun): string => `reviewdesk-${run.guid}${RESULT_EXTENSION}`

const SARIF_OR_JSON = /(?:\.reviewdesk)?\.(?:sarif|json)$/iu

export const resultFileName = (name: string, fallback: string): string => {
  if (isResultFile(name)) return name

  const stem = name.replace(SARIF_OR_JSON, "")

  return stem === "" ? fallback : `${stem}${RESULT_EXTENSION}`
}

export const replyCount = (run: ReviewRun): number => run.findings.reduce((count, finding) => count + finding.replies.length, 0)
