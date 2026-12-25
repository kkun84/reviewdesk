import { expect, test } from "./fixtures.ts"
import { reviewedWorkspace } from "./review-runs.ts"

const LINK = "[ログを表示](command:workbench.action.terminal.new)"
const MARKUP = `${LINK} <img src=x onerror=alert(1)>`

const TITLE = `観点の題 ${MARKUP}`
const MESSAGE = `指摘の文 ${MARKUP}`
const FIX = `修正案の説明 ${MARKUP}`
const REPLY = `返信の文 ${MARKUP}`
const EDITED = `編集した返信の文 ${MARKUP}`

const FIRST_TIME = "2026-12-12T01:00:00.000Z"
const EDITED_TIME = "2026-12-12T02:00:00.000Z"

const author = { name: "suzuki", kind: "person" }

const replies = [
  { id: "4b3c2d1e-0f9a-4b8c-9d7e-6f5a4b3c2d1e", timeUtc: FIRST_TIME, author, message: { text: REPLY } },
  {
    id: "5c4d3e2f-1a0b-4c9d-8e8f-7a6b5c4d3e2f",
    timeUtc: FIRST_TIME,
    author,
    message: { text: EDITED },
    versions: [
      { timeUtc: FIRST_TIME, message: { text: "編集する前の文" } },
      { timeUtc: EDITED_TIME, message: { text: EDITED } }
    ]
  }
]

const run = await reviewedWorkspace({
  files: {
    "review-criteria/naming.md": `---\nshortDescription: ${JSON.stringify(TITLE)}\nfullDescription: 変数名を見る。\n---\n# 命名規則\n`,
    "src/main.c": "int tmp2;\n"
  },
  targets: ["src"],
  findings: {
    "review-criteria/naming.md": [{ file: "src/main.c", startLine: 1, message: MESSAGE, fix: { description: FIX, lines: ["int count;"] } }]
  }
})

const received = (rewrite: (result: string) => string): Readonly<Record<string, string>> =>
  Object.fromEntries(Object.entries(run).map(([path, text]) => [path, path.endsWith(".reviewdesk.sarif") ? rewrite(text) : text]))

test.describe("リンクとHTMLを書いた結果ファイル", () => {
  test.use({
    files: received((result) =>
      result.replace('"suppressions": []', () => `"suppressions": [], "properties": ${JSON.stringify({ reviewRun: { replies } })}`)
    )
  })

  test("観点の題、指摘、修正案の説明、返信に書いたリンクとHTMLを、概要とコメントに文字のまま表示する", async ({ workbench }) => {
    const view = await workbench.openHistory()
    const overview = await workbench.openRunOverview(view, /1 finding in 1 file/u)
    await expect(overview.getByRole("link", { name: TITLE, exact: true })).toBeVisible()

    await workbench.openRunFile(view, /1 finding in 1 file/u, /^main\.c/u)

    for (const text of [MESSAGE, `Suggested change: ${FIX}`, REPLY, EDITED]) {
      await expect(workbench.commentThreads.getByText(text, { exact: true })).toBeVisible()
    }
  })
})

test.describe("読み込めない結果ファイル", () => {
  test.use({ files: received((result) => result.replace(/(?<="location": \{[^}]*"uriBaseId": ")[^"]*/u, "UNKNOWN")) })

  test("通知には結果ファイルの名前だけを出し、「Show Log」で開くログに理由を出す", async ({ workbench }) => {
    const view = await workbench.openHistory()
    await workbench.contextMenu(workbench.treeItem(view, /Could not load/u), "Import Replies from Clipboard")

    await expect(workbench.notification(/^Could not load the result file [\w-]+\.reviewdesk\.sarif\.$/u)).toBeVisible()
    await workbench.notificationButton("Show Log").click()
    await expect(workbench.output).toContainText("UNKNOWN")
  })
})

test.describe("ファイルの名前にリンクを書いた結果ファイル", () => {
  test.use({ files: received((result) => result.replaceAll('"src/main.c"', JSON.stringify(encodeURI(`src/${LINK}`)))) })

  test("ワークスペースに無いファイルの名前に書いたリンクを、通知に文字のまま表示する", async ({ workbench }) => {
    const view = await workbench.openHistory()
    await workbench.openRunFile(view, /1 finding in 1 file/u, /ログを表示/u)
    await expect(workbench.commentThreads).toBeVisible()
    await workbench.editorAction("Open Current File").click()

    await expect(workbench.notification("[ログを表示] (command:workbench.action.terminal.new)")).toBeVisible()
  })
})
