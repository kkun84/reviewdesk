import { expect, test } from "./fixtures.ts"
import type { Workbench } from "./pages/workbench.ts"
import { reviewedWorkspace } from "./review-runs.ts"

const LINES = 120

const code = Array.from({ length: LINES }, (_, at) => `int value${at + 1};\n`).join("")

const WHOLE = "ファイル全体の指摘。"
const LINE_40 = "40行目の指摘。"
const LINE_80 = "80行目の1つ目の指摘。"
const LINE_80_SECOND = "80行目の2つ目の指摘。"

const ORDERED = [WHOLE, LINE_40, LINE_80, LINE_80_SECOND]

const findingsIn = (file: string) => ({
  "review-criteria/a.md": [
    { file, startLine: 80, message: LINE_80 },
    { file, startLine: 40, message: LINE_40 }
  ],
  "review-criteria/b.md": [
    { file, startLine: 80, message: LINE_80_SECOND },
    { file, startLine: 1, endLine: LINES, message: WHOLE }
  ]
})

const criteria = {
  "review-criteria/a.md": "---\nshortDescription: 観点A\nfullDescription: 観点Aを見る。\n---\n# 観点A\n",
  "review-criteria/b.md": "---\nshortDescription: 観点B\nfullDescription: 観点Bを見る。\n---\n# 観点B\n"
}

const folderRun = await reviewedWorkspace({
  files: { ...criteria, "src/main.c": code, "src/single.c": "int only;\n" },
  targets: ["src"],
  findings: {
    ...findingsIn("src/main.c"),
    "review-criteria/a.md": [
      ...findingsIn("src/main.c")["review-criteria/a.md"],
      { file: "src/single.c", startLine: 1, message: "1件だけの指摘。" }
    ]
  }
})

const diffRun = await reviewedWorkspace({
  files: { ...criteria, "v2/main.c": code },
  diff: {
    before: { "main.c": "int old;\n" },
    changes: {
      before: { repositoryUri: "https://github.com/example/app.git", revisionId: "a1b2c3d", label: "main" },
      after: { folder: "v2" },
      changes: [{ status: "modified", before: "main.c", after: "main.c" }]
    },
    patch: `--- main.c\n+++ main.c\n@@ -1 +1,${LINES} @@\n-int old;\n${code.replaceAll(/^/gmu, "+").slice(0, -1)}`
  },
  findings: findingsIn("main.c")
})

const NEAR_LINES = [2, 7, 12, 17, 22, 27]

const nearMessage = (line: number): string => `L${line}の指摘。`

const nearRun = await reviewedWorkspace({
  files: { ...criteria, "src/near.c": code },
  targets: ["src"],
  findings: {
    "review-criteria/a.md": NEAR_LINES.map((line) => ({ file: "src/near.c", startLine: line, message: nearMessage(line) }))
  }
})

const moverIn =
  (workbench: Workbench) =>
  async (button: string, from: string, to: string): Promise<void> => {
    await workbench.commentThread(from).getByRole("button", { name: button }).click()
    await expect(workbench.commentThread(to)).toBeInViewport({ ratio: 0.9 })
    await expect(workbench.commentThread(to).locator(":focus")).toHaveCount(1)
  }

const expectNavigation = async (workbench: Workbench): Promise<void> => {
  for (const [at, message] of ORDERED.entries()) {
    await expect(workbench.commentThread(message).getByText(new RegExp(`^${at + 1} of 4 · 観点[AB]$`, "u"))).toHaveCount(1)
  }

  const move = moverIn(workbench)
  await move("Go to Next Finding", WHOLE, LINE_40)
  await move("Go to Next Finding", LINE_40, LINE_80)
  await expect(workbench.commentThread(LINE_80_SECOND)).toBeInViewport()
  await move("Go to Previous Finding", LINE_80_SECOND, LINE_40)
}

test.describe("フォルダのレビュー", () => {
  test.use({ files: folderRun })

  test("コメントの見出しに何件中の何件目かを出し、ボタンで前後の位置の指摘へ移る。指摘が1件のファイルには出さない", async ({
    workbench
  }) => {
    const view = await workbench.openHistory()
    await workbench.openRunFile(view, /5 need action · src/u, /^main\.c/u)
    await expectNavigation(workbench)

    await workbench.commentThread(LINE_40).getByRole("button", { name: "Go to Previous Finding" }).click()
    await expect(workbench.commentThread(WHOLE).locator(":focus")).toHaveCount(1)

    await workbench.treeItem(view, /^single\.c/u).click()
    const single = workbench.commentThread("1件だけの指摘。")
    await expect(single.getByText("観点A", { exact: true })).toHaveCount(1)
    await expect(single.getByRole("button", { name: /^Go to/u })).toHaveCount(0)
  })
})

test.describe("差分のレビュー", () => {
  test.use({ files: diffRun })

  test("差分ビューの変更後の側で、前後の位置の指摘へ移る", async ({ workbench }) => {
    const view = await workbench.openHistory()
    await workbench.openRunFile(view, /4 need action · main → v2/u, /^main\.c/u)
    await expect(workbench.diffEditor).toBeVisible()
    await expectNavigation(workbench)
    await expect(workbench.diffEditor).toBeVisible()
  })
})

test.describe("コメントをコードの下に出す設定", () => {
  test.use({ files: nearRun, settings: { "comments.openView": "never", "comments.thread.experimental.style": "inline" } })

  test("コメントの一部だけが見えている指摘へ移っても、コメントが画面の外に出ない", async ({ workbench }) => {
    const view = await workbench.openHistory()
    await workbench.openRunFile(view, /6 need action · src/u, /^near\.c/u)
    const move = moverIn(workbench)

    for (const [at, line] of NEAR_LINES.slice(1).entries()) {
      await move("Go to Next Finding", nearMessage(NEAR_LINES[at] ?? 0), nearMessage(line))
    }
  })
})
