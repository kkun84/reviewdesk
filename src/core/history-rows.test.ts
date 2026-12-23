import { describe, expect, it } from "vitest"
import { HistoryRows, type HistoryFolder } from "./history-rows.ts"

interface Run {
  readonly source: string
  readonly shown: string
}

const run = (source: string, shown = "要対応1件"): Run => ({ source, shown })

const folder = (key: string, runs: ReadonlyArray<Run>, name = key): HistoryFolder<Run> => ({ key, name, runs })

const historyOf = (...folders: ReadonlyArray<HistoryFolder<Run>>) => {
  const rows = new HistoryRows<Run>((before, after) => JSON.stringify(before) === JSON.stringify(after))
  rows.update(folders)

  return rows
}

const valuesOf = (rows: HistoryRows<Run>) =>
  rows.top.map(({ value, children }) => (children.length === 0 ? value : [value, children.map((child) => child.value)]))

describe("HistoryRows", () => {
  it("フォルダが1つなら実行を、2つ以上ならフォルダとその下の実行を並べる", () => {
    const a = run("a/1")
    const b = run("b/1")

    expect(valuesOf(historyOf(folder("a", [a])))).toStrictEqual([a])
    expect(valuesOf(historyOf(folder("a", [a]), folder("b", [b])))).toStrictEqual([
      [{ kind: "workspace", name: "a" }, [a]],
      [{ kind: "workspace", name: "b" }, [b]]
    ])
    expect(valuesOf(historyOf())).toStrictEqual([])
  })

  it("初めての読み込みでは、全体を読み直す", () => {
    expect(new HistoryRows<Run>(Object.is).update([folder("a", [run("a/1")])])).toBe("all")
  })

  it("同じ内容を読み直した時は、読み直す行が無く、前と同じ要素を並べる", () => {
    const rows = historyOf(folder("a", [run("a/1"), run("a/2")]))
    const [first, second] = rows.top

    expect(rows.update([folder("a", [run("a/1"), run("a/2")])])).toStrictEqual([])
    expect(rows.top[0]).toBe(first)
    expect(rows.top[1]).toBe(second)
  })

  it("返信で表示が変わった実行だけを読み直す。渡すのは最初に並べたのと同じ要素で、中身は新しい", () => {
    const rows = historyOf(folder("a", [run("a/1"), run("a/2")]))
    const [first, second] = rows.top

    const stale = rows.update([folder("a", [run("a/1"), run("a/2", "要対応0件")])])

    expect(stale).toHaveLength(1)
    expect(stale[0]).toBe(second)
    expect(rows.top[0]).toBe(first)
    expect(rows.top[1]).toBe(second)
    expect(second?.value).toStrictEqual(run("a/2", "要対応0件"))
  })

  it("読み込めなくなった実行も、読み込めるように戻った実行も、同じ要素のまま読み直す", () => {
    const rows = historyOf(folder("a", [run("a/1")]))
    const [first] = rows.top

    for (const shown of ["読み込めません", "要対応1件"]) {
      const stale = rows.update([folder("a", [run("a/1", shown)])])

      expect(stale).toHaveLength(1)
      expect(stale[0]).toBe(first)
      expect(first?.value).toStrictEqual(run("a/1", shown))
    }
  })

  it.each([
    ["増えた", [run("a/1"), run("a/2")], [run("a/3"), run("a/1"), run("a/2")]],
    ["末尾に増えた", [run("a/1"), run("a/2")], [run("a/1"), run("a/2"), run("a/3")]],
    ["減った", [run("a/1"), run("a/2")], [run("a/1")]],
    ["入れ替わった", [run("a/1"), run("a/2")], [run("a/2"), run("a/1")]]
  ])("実行が%s時は全体を読み直し、残った実行には前と同じ要素を使う", (_change, before, after) => {
    const rows = historyOf(folder("a", before))
    const [first] = rows.top

    expect(rows.update([folder("a", after)])).toBe("all")
    expect(rows.top.map((row) => row.value)).toStrictEqual(after)
    expect(rows.top).toContain(first)
  })

  it("履歴フォルダを変えた時は、結果ファイルの名前が同じでも前の要素を使い回さず、前の要素は前の結果ファイルを指したままにする", () => {
    const rows = historyOf(folder("a", [run("a/hist/1.reviewdesk.sarif")]))
    const [before] = rows.top

    expect(rows.update([folder("a", [run("a/other/1.reviewdesk.sarif")])])).toBe("all")
    expect(rows.top[0]).not.toBe(before)
    expect(rows.top[0]?.value).toStrictEqual(run("a/other/1.reviewdesk.sarif"))
    expect(before?.value).toStrictEqual(run("a/hist/1.reviewdesk.sarif"))
  })
})

describe("マルチルートのHistoryRows", () => {
  it("片方の実行が増えた時は、そのフォルダだけを読み直し、どちらのフォルダの実行にも同じ要素を使う", () => {
    const rows = historyOf(folder("a", [run("a/1")]), folder("b", [run("b/1")]))
    const [a, b] = rows.top
    const a1 = a?.children[0]
    const b1 = b?.children[0]

    const stale = rows.update([folder("a", [run("a/1")]), folder("b", [run("b/2"), run("b/1")])])

    expect(stale).toHaveLength(1)
    expect(stale[0]).toBe(b)
    expect(rows.top[0]).toBe(a)
    expect(a?.children[0]).toBe(a1)
    expect(b?.children.map((row) => row.value)).toStrictEqual([run("b/2"), run("b/1")])
    expect(b?.children[1]).toBe(b1)
  })

  it("片方の実行の表示が変わった時は、その実行だけを読み直す", () => {
    const rows = historyOf(folder("a", [run("a/1")]), folder("b", [run("b/1")]))
    const b1 = rows.top[1]?.children[0]

    const stale = rows.update([folder("a", [run("a/1")]), folder("b", [run("b/1", "要対応0件")])])

    expect(stale).toHaveLength(1)
    expect(stale[0]).toBe(b1)
    expect(b1?.value).toStrictEqual(run("b/1", "要対応0件"))
  })

  it("2つのフォルダが同じ結果ファイルを出す時は、行の要素も識別子も分け、返信で表示が変われば両方を読み直す", () => {
    const shared = "w/sub/hist/1"
    const rows = historyOf(folder("w", [run(shared, "w 要対応1件")]), folder("w/sub", [run(shared, "w/sub 要対応1件")]))
    const parent = rows.top[0]?.children[0]
    const child = rows.top[1]?.children[0]

    expect(parent?.key).not.toBe(child?.key)

    const stale = rows.update([folder("w", [run(shared, "w 要対応0件")]), folder("w/sub", [run(shared, "w/sub 要対応0件")])])

    expect(stale).toHaveLength(2)
    expect(stale[0]).toBe(parent)
    expect(stale[1]).toBe(child)
    expect(parent?.value).toStrictEqual(run(shared, "w 要対応0件"))
    expect(child?.value).toStrictEqual(run(shared, "w/sub 要対応0件"))
  })

  it("フォルダの名前と実行の両方が変わった時は、そのフォルダだけを読み直す", () => {
    const rows = historyOf(folder("a", [run("a/1")]), folder("b", [run("b/1")]))
    const [a] = rows.top

    const stale = rows.update([folder("a", [run("a/1", "要対応0件")], "新しい名前"), folder("b", [run("b/1")])])

    expect(stale).toHaveLength(1)
    expect(stale[0]).toBe(a)
    expect(a?.value).toStrictEqual({ kind: "workspace", name: "新しい名前" })
    expect(a?.children[0]?.value).toStrictEqual(run("a/1", "要対応0件"))
  })
})
