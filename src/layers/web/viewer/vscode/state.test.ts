import { describe, expect, it } from "vitest"
import {
  chosenOf,
  closeTab,
  dragTo,
  drop,
  grab,
  navigate,
  nudge,
  openBeside,
  openTab,
  pinTab,
  resetPlace,
  selectTab,
  setThread,
  sizeOf,
  splitEditor,
  threadExpanded,
  vscodeStart,
  type Measure
} from "./state.ts"

const frame = {
  left: 500,
  top: 100,
  width: 320,
  height: 150,
  codeTop: 120,
  minLeft: 60,
  maxRight: 986,
  viewTop: 40,
  viewHeight: 600,
  headHeight: 31,
  documentHeight: 2000,
  minHeight: 90,
  maxHeight: 400,
  docked: false,
  others: []
}

describe("VS Codeの表示のエディタのタブ", () => {
  const start = vscodeStart(0)

  it("読み込んだ時は、最初のファイルをプレビューのタブで開き、ファイルが無ければ何も開かない", () => {
    expect(start.groups).toStrictEqual([{ tabs: ["file-0"], active: "file-0", preview: "file-0" }])
    expect(vscodeStart(null).groups).toStrictEqual([{ tabs: [], active: null, preview: null }])
  })

  it("プレビューで開くと前のプレビューを置き換え、固定して開くと置き換えない", () => {
    const replaced = openTab(start, "file-1", false)

    expect(replaced.groups[0]).toStrictEqual({ tabs: ["file-1"], active: "file-1", preview: "file-1" })

    const pinned = openTab(pinTab(replaced, 0, "file-1"), "file-2", false)

    expect(pinned.groups[0]).toStrictEqual({ tabs: ["file-1", "file-2"], active: "file-2", preview: "file-2" })
    expect(openTab(pinned, "overview", true).groups[0]).toStrictEqual({
      tabs: ["file-1", "file-2", "overview"],
      active: "overview",
      preview: "file-2"
    })
    expect(openTab(pinned, "file-2", true).groups[0]?.preview).toBeNull()
  })

  it("閉じたタブが今のタブなら右隣か左隣に移り、2つ目のグループが空になればグループを閉じる", () => {
    const opened = openTab(openTab(start, "file-1", true), "overview", true)

    expect(closeTab(selectTab(opened, 0, "file-1"), 0, "file-1").groups[0]?.active).toBe("overview")
    expect(closeTab(opened, 0, "overview").groups[0]?.active).toBe("file-1")

    const beside = openBeside(start, "criterion-naming")

    expect(beside.groups).toHaveLength(2)
    expect(beside.group).toBe(1)
    expect(closeTab(beside, 1, "criterion-naming")).toMatchObject({ groups: [{ tabs: ["file-0"] }], group: 0 })
    expect(splitEditor(start).groups[1]).toStrictEqual({ tabs: ["file-0"], active: "file-0", preview: null })
    expect(splitEditor(beside)).toBe(beside)
  })

  it("前に戻ると前に開いていたタブへ戻り、次に進むと戻る前のタブへ進む", () => {
    const moved = openTab(openTab(start, "file-1", true), "file-2", true)
    const back = navigate(moved, "back")

    expect(back.groups[0]?.active).toBe("file-1")
    expect(navigate(back, "forward").groups[0]?.active).toBe("file-2")
    expect(navigate(start, "back")).toBe(start)
  })
})

describe("VS Codeの表示のコメント", () => {
  const start = vscodeStart(0)

  it("開け閉めを決めるまでは、オープンの指摘を開き、クローズした指摘を畳む。閉じると返信欄も閉じる", () => {
    expect(threadExpanded(start, "a", true)).toBe(true)
    expect(threadExpanded(start, "a", false)).toBe(false)

    const closed = setThread({ ...start, replying: ["a", "b"] }, "a", false)

    expect(threadExpanded(closed, "a", true)).toBe(false)
    expect(closed.replying).toStrictEqual(["b"])
  })

  it("見出しをつかんで動かすと、つかんだ所からの移動の分だけずれた位置を、コードの上端からの距離で覚える", () => {
    const moved = drop(dragTo(grab(start, "a", "move", 100, 50, frame), 130, 20))

    expect(chosenOf(moved, "a")).toMatchObject({ left: 530, offsetTop: -50 })
    expect(moved.drag).toBeNull()
    expect(moved.front).toBe("a")
    expect(dragTo(start, 10, 10)).toBe(start)
  })

  it("動かしても見出しは見えている範囲から出ず、枠はコードの領域の左右の端から出ない", () => {
    const grabbed = grab(start, "a", "move", 0, 0, frame)

    expect(chosenOf(dragTo(grabbed, -1000, -1000), "a")).toMatchObject({ left: 60, offsetTop: 40 - 120 })
    expect(chosenOf(dragTo(grabbed, 1000, 1000), "a")).toMatchObject({ left: 986 - 320, offsetTop: 40 + 600 - 31 - 120 })
  })
})

describe("VS Codeの表示のコメントの大きさ", () => {
  const start = vscodeStart(0)

  it("枠の右と下をつかむと大きさを、左と上をつかむと反対側の端を保って大きさを変え、位置はその場で決まる", () => {
    expect(chosenOf(dragTo(grab(start, "a", "e", 0, 0, frame), 40, 0), "a")).toMatchObject({ width: 360, left: 500, offsetTop: null })
    expect(chosenOf(dragTo(grab(start, "a", "w", 0, 0, frame), 20, 0), "a")).toMatchObject({ width: 300, left: 520 })
    expect(chosenOf(dragTo(grab(start, "a", "s", 0, 0, frame), 0, 50), "a")).toMatchObject({ height: 200, offsetTop: -20 })
    expect(chosenOf(dragTo(grab(start, "a", "n", 0, 0, frame), 0, 50), "a")).toMatchObject({ height: 100, offsetTop: 30 })
  })

  it("大きさは中身の高さと最小の大きさの間に収め、左右はコードの領域の端まで、上は文書の上端までにする", () => {
    expect(chosenOf(dragTo(grab(start, "a", "s", 0, 0, frame), 0, 1000), "a").height).toBe(400)
    expect(chosenOf(dragTo(grab(start, "a", "s", 0, 0, frame), 0, -1000), "a").height).toBe(90)
    expect(chosenOf(dragTo(grab(start, "a", "e", 0, 0, frame), -1000, 0), "a").width).toBe(240)
    expect(chosenOf(dragTo(grab(start, "a", "e", 0, 0, frame), 1000, 0), "a").width).toBe(986 - 500)
    expect(chosenOf(dragTo(grab(start, "a", "w", 0, 0, frame), -1000, 0), "a")).toMatchObject({ width: 760, left: 60 })
    expect(chosenOf(dragTo(grab(start, "a", "n", 0, 0, { ...frame, top: 20, maxHeight: 900 }), 0, -1000), "a")).toMatchObject({
      height: 170,
      offsetTop: -120
    })
  })

  it("左右の端で大きさを変えても上下の位置は決めず、自動の位置のまま高さの変化に付いていく", () => {
    expect(chosenOf(dragTo(grab(start, "a", "w", 0, 0, frame), 20, 0), "a").offsetTop).toBeNull()
  })

  it("1つをドラッグし始めると、自動で置かれていた他のコメントはその時の位置に留まり、よけない", () => {
    const others = [{ guid: "b", left: 400, offsetTop: 30 }]
    const moved = dragTo(grab(start, "a", "move", 0, 0, { ...frame, others }), 10, 0)

    expect(chosenOf(moved, "b")).toMatchObject({ left: 400, offsetTop: 30 })
    expect(
      chosenOf(
        dragTo(
          grab({ ...start, chosen: { b: { ...chosenOf(start, "b"), left: 9, offsetTop: 9 } } }, "a", "move", 0, 0, { ...frame, others }),
          10,
          0
        ),
        "b"
      )
    ).toMatchObject({ left: 9, offsetTop: 9 })
  })

  it("コードの下に差し込んだコメントは、下の端で高さだけを変える", () => {
    const docked = { ...frame, docked: true }

    expect(chosenOf(dragTo(grab(start, "a", "s", 0, 0, docked), 0, 30), "a")).toMatchObject({ dockedHeight: 180, height: null, left: null })
    expect(chosenOf(dragTo(grab(start, "a", "e", 0, 0, docked), 30, 0), "a")).toMatchObject({ dockedHeight: null, width: null })
  })

  it("最後に選んだ大きさは、その後に表示するコメントの既定の大きさになり、表示中のコメントの大きさは変えない", () => {
    const measure: Measure = {
      width: 1000,
      height: 600,
      contentLeft: 60,
      scrollTop: 0,
      scrollHeight: 600,
      lineHeight: 19,
      charWidth: 7.7,
      rows: [],
      boxes: { b: { width: 320, natural: 320, height: 150, head: 31, fixed: 110, comments: 40 } },
      ranges: {}
    }

    const resized = drop(dragTo(grab({ ...start, measures: { 0: measure } }, "a", "e", 0, 0, frame), 80, 0))

    expect(resized.lastSize).toStrictEqual({ width: 400, height: null, dockedHeight: null })
    expect(sizeOf(resized, "b").width).toBeNull()
    expect(sizeOf(resized, "c").width).toBe(400)
  })

  it("見出しをダブルクリックすると、最後に選んだ大きさを忘れ、位置と大きさを自動に戻す。差し込んだコメントは高さだけを戻す", () => {
    const resized = drop(dragTo(grab(start, "a", "s", 0, 0, frame), 0, 50))
    const reset = resetPlace(resized, "a", false)

    expect(chosenOf(reset, "a")).toStrictEqual({ left: null, offsetTop: null, width: null, height: null, dockedHeight: null })
    expect(reset.lastSize.height).toBeNull()

    const docked = drop(dragTo(grab(start, "a", "s", 0, 0, { ...frame, docked: true }), 0, 30))

    expect(resetPlace(docked, "a", true).lastSize.dockedHeight).toBeNull()
    expect(chosenOf(resetPlace(docked, "a", true), "a").dockedHeight).toBeNull()
  })

  it("キーで少しずつ動かす時も、ドラッグと同じ範囲に収める", () => {
    expect(chosenOf(nudge(start, "a", 16, -16, frame), "a")).toMatchObject({ left: 516, offsetTop: -36 })
    expect(chosenOf(nudge(start, "a", -1000, 0, frame), "a").left).toBe(60)
  })
})
