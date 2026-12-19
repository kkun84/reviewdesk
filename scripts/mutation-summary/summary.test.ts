import { describe, expect, it } from "vitest"
import { decodeReport, formatSummary, parseRunLog } from "./summary.ts"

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

const withStatuses = (statuses: ReadonlyArray<string>) =>
  decodeReport(
    JSON.stringify({
      files: {
        "src/s.ts": {
          source: "x\n",
          mutants: statuses.map((status, index) => ({ id: `m${index}`, replacement: "y", location: at(1, 1, 1, 2), status }))
        }
      },
      findings: []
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
  it("スコアと状態ごとの数に続けて、検出できなかったミュータントを、場所の順に、理由と書き換えとキーの表にする", () => {
    const summary = formatSummary(report([gap("or", "notDetected"), gap("block", "notReached"), gap("template", "notInfected")]))

    expect(summary).toBe(
      [
        "スコアは25.0%です(検出1個、未検出3個)。",
        "",
        "| 状態 | 意味 | 数 |",
        "| --- | --- | --- |",
        "| Killed | 検出: テストが落ちた | 1 |",
        "| Survived | 未検出: テストが全部通った | 2 |",
        "| NoCoverage | 未検出: どのテストも実行しない | 1 |",
        "",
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
    expect(summary.endsWith("その他の通知:\n\n- newTestNoKills: A new test kills nothing.\n")).toBe(true)
  })

  it("長い書き換え前のコードは80文字で切る", () => {
    const long = `const v = ${"a".repeat(100)}`

    const summary = formatSummary(
      decodeReport(
        JSON.stringify({
          files: {
            "src/c.ts": { source: long, mutants: [{ id: "long", replacement: "0", location: at(1, 11, 1, 111), status: "Survived" }] }
          },
          findings: [gap("long", "notDetected")]
        })
      )
    )

    expect(summary).toContain(`| \`${"a".repeat(79)}…\` → \`0\` |`)
  })

  it("検出できなかったミュータントが無ければ、そう書く", () => {
    expect(formatSummary(withStatuses(["Killed"]))).toBe(
      [
        "スコアは100.0%です(検出1個、未検出0個)。",
        "",
        "| 状態 | 意味 | 数 |",
        "| --- | --- | --- |",
        "| Killed | 検出: テストが落ちた | 1 |",
        "",
        "検出できなかったミュータントはありません。",
        ""
      ].join("\n")
    )
  })
})

describe("formatSummaryのスコアと状態ごとの数", () => {
  it("スコアは、時間切れと実行の破壊を検出に数え、型検査を通らないものと検査から外したものと実行していないものを除く", () => {
    const summary = formatSummary(
      withStatuses(["Killed", "Timeout", "RuntimeError", "Survived", "CompileError", "Ignored", "Pending", "Pending"])
    )

    expect(summary.startsWith("スコアは75.0%です(検出3個、未検出1個)。\n")).toBe(true)
    expect(summary).toContain("| Timeout | 検出: 時間切れになった | 1 |")
    expect(summary).toContain("| RuntimeError | 検出: テストの外で実行が壊れた | 1 |")
    expect(summary).toContain("| CompileError | 対象外: 型検査を通らない | 1 |")
    expect(summary).toContain("| Ignored | 対象外: 等価と記録したか、検査から外した | 1 |")
    expect(summary).toContain("| Pending | 対象外: 差分の外か、時間の上限を超えて実行していない | 2 |")
  })

  it("スコアを付けるミュータントが無ければ、そう書き、実行していないものの数は表にする", () => {
    const summary = formatSummary(withStatuses(["Pending", "Pending"]))

    expect(summary.startsWith("スコアを付けるミュータントはありません。\n")).toBe(true)
    expect(summary).toContain("| Pending | 対象外: 差分の外か、時間の上限を超えて実行していない | 2 |")
  })

  it("ミュータントが無ければ、数の表を出さない", () => {
    expect(formatSummary(withStatuses([]))).toBe("スコアを付けるミュータントはありません。\n\n検出できなかったミュータントはありません。\n")
  })

  it("知らない状態のミュータントがあるレポートは読まない", () => {
    expect(() => withStatuses(["Unknown"])).toThrow('at ["files"]["src/s.ts"]["mutants"][0]["status"]')
  })
})

describe("parseRunLog", () => {
  it("差分の実行の出力から、差分の対象と全体の数、実行した数、使い回した数、時間の上限で実行していない数を読む", () => {
    const log = [
      "mutants: 37 in the diff, 2 rechecked (1234 in total; executed 30, reused 1190)",
      "Killed 30 · Survived 2 · Pending 5",
      "score (changed code): 93.8% [high]  (812.4s)",
      "not run: 5 over the time budget (--time-budget)"
    ].join("\n")

    expect(parseRunLog(log)).toStrictEqual({ inDiff: 37, total: 1234, executed: 30, reused: 1190, overBudget: 5 })
  })

  it("全件の実行の出力には差分の対象が無く、時間の上限の行が無ければ、実行していない数を0にする", () => {
    expect(parseRunLog("mutants: 1234 (executed 12, reused 1222)\nKilled 1234\n")).toStrictEqual({
      inDiff: undefined,
      total: 1234,
      executed: 12,
      reused: 1222,
      overBudget: 0
    })
  })

  it("実行していない理由が複数あっても、時間の上限の数だけを読む", () => {
    expect(
      parseRunLog(
        "mutants: 3 (executed 1, reused 0)\nnot run: 1 sampled out (--mutants-per-line), 2 over the time budget (--time-budget)\n"
      ).overBudget
    ).toBe(2)
  })

  it("ミュータントの数の行が無い出力は読まない", () => {
    expect(() => parseRunLog("score: n/a (no mutants to score)\n")).toThrow("`mutants:`の行がありません")
  })
})

describe("formatSummaryの実行の内訳", () => {
  it("スコアの後に、時間の上限で実行していないミュータントがあることと、実行の内訳の表を書く", () => {
    const summary = formatSummary(withStatuses(["Killed", "Pending"]), {
      run: { inDiff: 2, total: 10, executed: 1, reused: 8, overBudget: 1 }
    })

    expect(summary).toBe(
      [
        "スコアは100.0%です(検出1個、未検出0個)。",
        "",
        "時間の上限で、1個のミュータントを実行していません。スコアに含めず、次の実行で動かします。",
        "",
        "| 実行の内訳 | 数 |",
        "| --- | --- |",
        "| 差分の対象 | 2 |",
        "| 全体 | 10 |",
        "| 実行した | 1 |",
        "| 前回の判定を使い回した | 8 |",
        "| 時間の上限で実行していない | 1 |",
        "",
        "| 状態 | 意味 | 数 |",
        "| --- | --- | --- |",
        "| Killed | 検出: テストが落ちた | 1 |",
        "| Pending | 対象外: 差分の外か、時間の上限を超えて実行していない | 1 |",
        "",
        "検出できなかったミュータントはありません。",
        ""
      ].join("\n")
    )
  })

  it("全件の実行では差分の対象の行を出さず、時間の上限で実行していないものが無ければ、その文を出さない", () => {
    const summary = formatSummary(withStatuses(["Killed"]), {
      run: { inDiff: undefined, total: 1, executed: 0, reused: 1, overBudget: 0 }
    })

    expect(summary).toContain("| 実行の内訳 | 数 |\n| --- | --- |\n| 全体 | 1 |")
    expect(summary).not.toContain("差分の対象")
    expect(summary).not.toContain("実行していません")
  })
})
