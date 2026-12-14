import { describe, expect, it } from "vitest"
import { decodeReport, formatSummary } from "./summary.ts"

const at = (line: number, column: number, endLine: number, endColumn: number) => ({
  start: { line, column },
  end: { line: endLine, column: endColumn }
})

const report = (findings: ReadonlyArray<object>) =>
  decodeReport(
    JSON.stringify({
      files: {
        "src/b.ts": {
          source: "const a = x === 1 || y\nconst b = 1\n",
          mutants: [
            { id: "or", replacement: "x === 1 && y", location: at(1, 11, 1, 23), status: "Survived" },
            { id: "killed", replacement: "false", location: at(1, 11, 1, 18), status: "Killed" }
          ]
        },
        "src/a.ts": {
          source: "if (ok) {\n  run()\n}\nconst s = `${t}`\n",
          mutants: [
            { id: "block", replacement: "{}", location: at(1, 9, 3, 2), status: "NoCoverage" },
            { id: "template", replacement: "``", location: at(4, 11, 4, 17), status: "Survived" }
          ]
        }
      },
      findings,
      schemaVersion: "2"
    })
  )

const gap = (key: string, gapName: string) => ({
  kind: "mutationGap",
  severity: "warning",
  key,
  gap: gapName,
  message: "Review this mutant."
})

describe("formatSummary", () => {
  it("検出できなかったミュータントを、場所の順に、理由と書き換えとキーの表にする", () => {
    const summary = formatSummary(report([gap("or", "notDetected"), gap("block", "notReached"), gap("template", "notInfected")]))

    expect(summary).toBe(
      [
        "検出できなかったミュータントが3個あります。等価なミュータントは`pnpm exec mutator accept <キー> --reason <理由>`で記録します。",
        "",
        "| 場所 | 理由 | 書き換え | キー |",
        "| --- | --- | --- | --- |",
        "| src/a.ts:1 | どのテストも実行しない | `{ run() }` → `{}` | `block` |",
        "| src/a.ts:4 | テストは実行するが、値の変わる入力が無い | `` `${t}` `` → ``` `` ``` | `template` |",
        "| src/b.ts:1 | 値は変わるが、落ちるテストが無い | `x === 1 \\|\\| y` → `x === 1 && y` | `or` |",
        ""
      ].join("\n")
    )
  })

  it("リンクの元を渡すと、場所をその行へのリンクにする", () => {
    expect(formatSummary(report([gap("or", "notDetected")]), { blobBase: "https://github.com/o/r/blob/abc" })).toContain(
      "| [src/b.ts:1](https://github.com/o/r/blob/abc/src/b.ts#L1) |"
    )
  })

  it("知らない理由はそのまま書き、ミュータントを指さない知らせは表の後に挙げる", () => {
    const summary = formatSummary(
      report([gap("or", "somethingNew"), { kind: "newTestNoKills", severity: "info", message: "A new test kills nothing." }])
    )

    expect(summary).toContain("| somethingNew |")
    expect(summary.endsWith("ほかの知らせ:\n\n- newTestNoKills: A new test kills nothing.\n")).toBe(true)
  })

  it("長い書き換え前のコードは80文字で切る", () => {
    const long = `const v = ${"a".repeat(100)}`

    const summary = formatSummary(
      decodeReport(
        JSON.stringify({
          files: { "src/c.ts": { source: long, mutants: [{ id: "long", replacement: "0", location: at(1, 11, 1, 111) }] } },
          findings: [gap("long", "notDetected")]
        })
      )
    )

    expect(summary).toContain(`| \`${"a".repeat(79)}…\` → \`0\` |`)
  })

  it("検出できなかったミュータントが無ければ、そう書く", () => {
    expect(formatSummary(report([]))).toBe("検出できなかったミュータントはありません。\n")
  })
})
