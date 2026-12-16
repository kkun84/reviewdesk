import { describe, expect, it } from "vitest"
import { buildTree } from "../../../core/file-tree.ts"
import type { FileFindings } from "../../../core/run-view.ts"
import type { FileEntry } from "./file-list.ts"
import { flattenTree, toggled, treeMove } from "./tree-nav.ts"

const entry = (path: string, index: number) => {
  const file: FileFindings = { path, findings: [] }

  return { path, value: { file, index } satisfies FileEntry }
}

const tree = buildTree([entry("src/a.c", 0), entry("src/lib/b.c", 1), entry("README.md", 2)])

describe("flattenTree", () => {
  it("畳んだフォルダの中を出さず、行に親と深さを付ける", () => {
    expect(flattenTree(tree, new Set()).map((row) => [row.key, row.parent, row.depth])).toStrictEqual([
      ["/src", null, 0],
      ["/src/lib", "/src", 1],
      ["file-1", "/src/lib", 2],
      ["file-0", "/src", 1],
      ["file-2", null, 0]
    ])
    expect(flattenTree(tree, new Set(["/src"])).map((row) => row.key)).toStrictEqual(["/src", "file-2"])
  })
})

describe("treeMove", () => {
  const rows = flattenTree(tree, new Set())
  const folded = flattenTree(tree, new Set(["/src/lib"]))

  it("上下とHomeとEndで、見えている行の間を移る", () => {
    expect(treeMove(rows, "/src", "ArrowDown")).toStrictEqual({ focus: "/src/lib" })
    expect(treeMove(rows, "/src", "ArrowUp")).toStrictEqual({ focus: "/src" })
    expect(treeMove(rows, "file-0", "End")).toStrictEqual({ focus: "file-2" })
    expect(treeMove(rows, "file-0", "Home")).toStrictEqual({ focus: "/src" })
  })

  it("右で畳んだフォルダを開き、開いたフォルダでは最初の子に移る。左で開いたフォルダを畳み、それ以外は親に移る", () => {
    expect(treeMove(folded, "/src/lib", "ArrowRight")).toStrictEqual({ focus: "/src/lib", toggle: "/src/lib" })
    expect(treeMove(rows, "/src/lib", "ArrowRight")).toStrictEqual({ focus: "file-1" })
    expect(treeMove(rows, "file-1", "ArrowRight")).toStrictEqual({ focus: "file-1" })
    expect(treeMove(rows, "/src/lib", "ArrowLeft")).toStrictEqual({ focus: "/src/lib", toggle: "/src/lib" })
    expect(treeMove(rows, "file-1", "ArrowLeft")).toStrictEqual({ focus: "/src/lib" })
    expect(treeMove(rows, "file-2", "ArrowLeft")).toStrictEqual({ focus: "file-2" })
  })

  it("EnterとSpaceで、ファイルを開き、フォルダを開け閉めする。ほかのキーと知らない行は扱わない", () => {
    expect(treeMove(rows, "file-2", "Enter")).toStrictEqual({ focus: "file-2", activate: "file-2" })
    expect(treeMove(rows, "/src", " ")).toStrictEqual({ focus: "/src", toggle: "/src" })
    expect(treeMove(rows, "file-2", "a")).toBeUndefined()
    expect(treeMove(rows, "gone", "ArrowDown")).toStrictEqual({ focus: "/src" })
    expect(treeMove([], "gone", "ArrowDown")).toBeUndefined()
  })

  it("toggledは、あれば除き、無ければ足す", () => {
    expect(toggled(["a", "b"], "a")).toStrictEqual(["b"])
    expect(toggled(["a"], "b")).toStrictEqual(["a", "b"])
  })
})
