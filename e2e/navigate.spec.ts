import { expect, test } from "./fixtures.ts"
import type { Workbench } from "./pages/workbench.ts"
import { reviewedWorkspace } from "./review-runs.ts"

const LINES = 120

const code = Array.from({ length: LINES }, (_, at) => `int value${at + 1};\n`).join("")

const ORDERED = ["ファイル全体の指摘。", "40行目の指摘。", "80行目の1つ目の指摘。", "80行目の2つ目の指摘。"] as const

const findingsIn = (file: string) => ({
  "review-criteria/a.md": [
    { file, startLine: 80, message: ORDERED[2] },
    { file, startLine: 40, message: ORDERED[1] }
  ],
  "review-criteria/b.md": [
    { file, startLine: 80, message: ORDERED[3] },
    { file, startLine: 1, endLine: LINES, message: ORDERED[0] }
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

const expectNavigation = async (workbench: Workbench): Promise<void> => {
  const threads = ORDERED.map((message) => workbench.commentThread(message))

  const move = async (button: string, from: number, to: number): Promise<void> => {
    await threads.at(from)?.getByRole("button", { name: button }).click()
    await expect(workbench.commentThread(ORDERED.at(to) ?? "")).toBeInViewport()
  }

  for (const [at, message] of ORDERED.entries()) {
    await expect(workbench.commentThread(message).getByText(new RegExp(`^${at + 1} of 4 · 観点[AB]$`, "u"))).toHaveCount(1)
  }

  await move("Go to Next Finding", 0, 1)
  await move("Go to Next Finding", 1, 2)
  await move("Go to Next Finding", 2, 3)
  await move("Go to Next Finding", 3, 0)
  await move("Go to Previous Finding", 0, 3)
  await move("Go to Previous Finding", 3, 2)
  await move("Go to Previous Finding", 2, 1)
}

test.describe("フォルダのレビュー", () => {
  test.use({ files: folderRun })

  test("コメントの見出しに何件中の何件目かを出し、ボタンで前後の指摘へ順に移る。指摘が1件のファイルには出さない", async ({ workbench }) => {
    const view = await workbench.openHistory()
    await workbench.openRunFile(view, /5 need action · src/u, /^main\.c/u)
    await expectNavigation(workbench)

    await workbench.treeItem(view, /^single\.c/u).click()
    const single = workbench.commentThread("1件だけの指摘。")
    await expect(single.getByText("観点A", { exact: true })).toHaveCount(1)
    await expect(single.getByRole("button", { name: /^Go to/u })).toHaveCount(0)
  })
})

test.describe("差分のレビュー", () => {
  test.use({ files: diffRun })

  test("差分ビューの変更後の側で、前後の指摘へ順に移る", async ({ workbench }) => {
    const view = await workbench.openHistory()
    await workbench.openRunFile(view, /4 need action · main → v2/u, /^main\.c/u)
    await expect(workbench.diffEditor).toBeVisible()
    await expectNavigation(workbench)
    await expect(workbench.diffEditor).toBeVisible()
  })
})
