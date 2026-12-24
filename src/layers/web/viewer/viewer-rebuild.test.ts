import { Predicate } from "effect"
import type { View } from "effect/ui"
import { assert, describe, expect, it } from "vitest"
import { SECOND_FINDING, severalSarif } from "../../test/viewer-files.ts"
import { Viewer } from "./viewer.ts"
import { isLoaded, load, type Loaded } from "./viewer-model.ts"

type Drawn = View.Element<unknown>

const elementsIn = (node: View.Node<unknown>): ReadonlyArray<Drawn> =>
  Predicate.isTagged(node, "Element") ? [node, ...node.children.flatMap((child) => elementsIn(child))] : []

const hasClass = (node: View.Node<unknown>, name: string): boolean =>
  Predicate.isTagged(node, "Element") && (node.attrs["class"] ?? "").split(" ").includes(name)

const rebuiltAfter = (change: Partial<Loaded>) => {
  const loaded = load(severalSarif)
  assert(isLoaded(loaded))
  const store = { lazy: undefined }

  const draw = (model: Loaded) => elementsIn(Viewer.view(model, { language: "ja" }, undefined, undefined, undefined, undefined, store))

  const before = new Set(draw(loaded))
  const after = draw({ ...loaded, ...change })

  const rebuilt = (isPart: (node: Drawn) => boolean): string => {
    const shown = after.filter((node) => isPart(node))

    return `${shown.filter((node) => !before.has(node)).length}/${shown.length}`
  }

  return {
    side: rebuilt((node) => node.tag === "aside"),
    fileHead: rebuilt((node) => hasClass(node, "file-head")),
    codeRows: rebuilt((node) => node.tag === "tr" && node.children.some((cell) => hasClass(cell, "code"))),
    fixes: rebuilt((node) => hasClass(node, "fix")),
    findings: rebuilt((node) => node.tag === "article")
  }
}

describe("Viewerで入力した時に作り直す範囲", () => {
  it("返信を入力すると、その指摘だけを作り直し、一覧、見出し、コードの行、修正案、他の指摘は作り直さない", () => {
    expect(rebuiltAfter({ drafts: { [SECOND_FINDING]: "直す。" } })).toStrictEqual({
      side: "0/1",
      fileHead: "0/1",
      codeRows: "0/212",
      fixes: "0/2",
      findings: "1/2"
    })
  })

  it("名前を入力すると、指摘だけを作り直し、一覧、見出し、コードの行、修正案は作り直さない", () => {
    expect(rebuiltAfter({ author: "suzuki" })).toStrictEqual({
      side: "0/1",
      fileHead: "0/1",
      codeRows: "0/212",
      fixes: "0/2",
      findings: "2/2"
    })
  })
})
