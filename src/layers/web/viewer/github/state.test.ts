import { describe, expect, it } from "vitest"
import { closeReply, expandGap, githubStart, openReply, revealOf, toggleCollapsed, toggleShown, toggleViewed } from "./state.ts"

describe("GitHubの表示の状態", () => {
  const start = githubStart(0)

  it("確認済みにするとファイルを畳み、外すと開く。畳むのは確認済みと別に切り替えられる", () => {
    const viewed = toggleViewed(start, 1)

    expect(viewed).toMatchObject({ viewed: [1], collapsed: [1] })
    expect(toggleViewed(viewed, 1)).toMatchObject({ viewed: [], collapsed: [] })
    expect(toggleCollapsed(viewed, 1)).toMatchObject({ viewed: [1], collapsed: [] })
    expect(toggleViewed(toggleCollapsed(start, 1), 1)).toMatchObject({ viewed: [1], collapsed: [1] })
  })

  it("広げた行の数を、ファイルと畳んだ箇所ごとに覚える", () => {
    const expanded = expandGap(expandGap(start, "0:1", "up", 50), "0:1", "down", 50)

    expect(revealOf(expanded, 0)(1)).toStrictEqual({ top: 20, bottom: 20 })
    expect(revealOf(expanded, 0)(2)).toStrictEqual({ top: 0, bottom: 0 })
    expect(revealOf(expanded, 1)(1)).toStrictEqual({ top: 0, bottom: 0 })
  })

  it("返信欄と解決済みの会話の開け閉めを、指摘ごとに覚える", () => {
    expect(openReply(openReply(start, "a"), "a").replying).toStrictEqual(["a"])
    expect(closeReply(openReply(start, "a"), "a").replying).toStrictEqual([])
    expect(toggleShown(toggleShown(start, "a"), "a").shown).toStrictEqual([])
  })
})
