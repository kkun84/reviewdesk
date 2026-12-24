import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { renderSarif } from "../core/review-run.ts"
import { testLayer } from "../layers/test/index.ts"
import { findingGuid, sampleRun, toRun } from "../layers/test/runs.ts"
import { InvalidResultFile } from "./errors.ts"
import { WrongWorkspace } from "./errors.ts"
import { listFindings } from "./finding-list.ts"

const RESULT = ".review-history/20261213-073503-e688.reviewdesk.sarif"
const guid = findingGuid(0)

const revisionRun = toRun({
  kind: "diff",
  successful: true,
  criteria: [],
  files: ["src/app/main.c"],
  afterRevision: true,
  findings: [{ criterion: 0, file: 0, level: "warning", message: "m", startLine: 1, lines: 0, startColumn: undefined, width: undefined }]
})

const layer = (text: string) => testLayer({ files: { [RESULT]: text } })

describe("listFindings", () => {
  it.effect("結果ファイルの指摘を表示用の値にし、対応を求める数を数える", () =>
    Effect.gen(function* () {
      const list = yield* listFindings(RESULT)

      expect(list.open).toBe(1)
      expect(list.findings.map((view) => [view.guid, view.file, view.startLine, view.state])).toStrictEqual([
        [guid, "src/app/main.c", 42, "open"]
      ])
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )

  it.effect("ワークスペースの今のファイルを読み、指摘の行が今どこにあるか、古い指摘かを付ける", () =>
    Effect.gen(function* () {
      const list = yield* listFindings(RESULT)

      expect(list.findings.map((view) => view.anchor)).toStrictEqual([{ kind: "outdated" }])
    }).pipe(Effect.provide(testLayer({ files: { [RESULT]: renderSarif(sampleRun), "src/app/main.c": "int main(void) {}\n" } })))
  )

  it.effect("今のファイルが無ければ、ファイルが消えたとする", () =>
    Effect.gen(function* () {
      const list = yield* listFindings(RESULT)

      expect(list.findings.map((view) => view.anchor)).toStrictEqual([{ kind: "deleted" }])
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )

  it.effect("リビジョンに付いた指摘には、今のファイルでの位置を付けない", () =>
    Effect.gen(function* () {
      const list = yield* listFindings(RESULT)

      expect(list.findings.map((view) => [view.workspaceFile, view.anchor])).toStrictEqual([[undefined, undefined]])
    }).pipe(Effect.provide(layer(renderSarif(revisionRun))))
  )

  it.effect("レビューしたファイルが、作業ディレクトリに無く、結果ファイルの上のフォルダにあれば、そのフォルダを示して断る", () =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(listFindings(`packages/app/${RESULT}`))).toStrictEqual(new WrongWorkspace({ folder: "packages/app" }))
    }).pipe(
      Effect.provide(
        testLayer({
          files: {
            [`packages/app/${RESULT}`]: renderSarif(sampleRun),
            "packages/app/src/app/main.c": "int main(void) {}\n",
            "packages/src/app/main.c": "int main(void) {}\n"
          }
        })
      )
    )
  )

  it.effect("レビューしたファイルが作業ディレクトリにあれば、結果ファイルの上のフォルダに同じ名前のファイルがあっても読む", () =>
    Effect.gen(function* () {
      const list = yield* listFindings(`packages/app/${RESULT}`)

      expect(list.findings.map((view) => view.anchor)).toStrictEqual([{ kind: "outdated" }])
    }).pipe(
      Effect.provide(
        testLayer({
          files: {
            [`packages/app/${RESULT}`]: renderSarif(sampleRun),
            "packages/app/src/app/main.c": "int main(void) {}\n",
            "src/app/main.c": "int main(void) {}\n"
          }
        })
      )
    )
  )

  it.effect("結果ファイルとして読めなければ、理由を返す", () =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(listFindings(RESULT))).toBeInstanceOf(InvalidResultFile)
    }).pipe(Effect.provide(layer("{")))
  )
})
