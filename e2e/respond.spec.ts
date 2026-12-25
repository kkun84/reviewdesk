import { readdir, readFile, writeFile } from "node:fs/promises"
import { userInfo } from "node:os"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { Schema } from "effect"
import type { Locator } from "@playwright/test"
import { expect, test } from "./fixtures.ts"
import type { Workbench } from "./pages/workbench.ts"
import type { Editor } from "./vscode.ts"
import { singleFindingWorkspace } from "./review-runs.ts"

const WATCHER_SETTLE_MS = 1000

const MESSAGE = "tmp2は役割が読み取れない。"

const run = await singleFindingWorkspace(MESSAGE)

const Sarif = Schema.fromJsonString(
  Schema.Struct({
    runs: Schema.Tuple([
      Schema.Struct({
        results: Schema.Tuple([
          Schema.Struct({
            suppressions: Schema.Array(Schema.Struct({ justification: Schema.String })),
            properties: Schema.optional(
              Schema.Struct({
                reviewRun: Schema.Struct({ replies: Schema.Array(Schema.Struct({ state: Schema.optional(Schema.String) })) })
              })
            )
          })
        ])
      })
    ])
  })
)

interface ElectronClipboard {
  readonly clipboard: { readonly readText: () => string; readonly writeText: (text: string) => void }
}

const writeClipboard = async (editor: Editor, text: string): Promise<void> => {
  await editor.app.evaluate(({ clipboard }: ElectronClipboard, written: string) => {
    clipboard.writeText(written)
  }, text)
}

const resultFile = async (workspace: string): Promise<string> => {
  const history = join(workspace, ".review-history")
  const name = (await readdir(history)).find((file) => file.endsWith(".reviewdesk.sarif")) ?? ""

  return join(history, name)
}

const savedResult = async (workspace: string) => {
  const [saved] = Schema.decodeSync(Sarif)(await readFile(await resultFile(workspace), "utf8")).runs[0].results

  return { reasons: saved.suppressions.map((suppression) => suppression.justification), replies: saved.properties?.reviewRun.replies ?? [] }
}

const withReply = (text: string, reply: string): string =>
  text.replace(
    '"suppressions": []',
    `"suppressions": [], "properties": { "reviewRun": { "replies": [{ "id": "4b3c2d1e-0f9a-4b8c-9d7e-6f5a4b3c2d1e", "timeUtc": "2026-12-12T01:00:00.000Z", "author": { "name": "suzuki", "kind": "person" }, "message": { "text": "${reply}" } }] } }`
  )

const withOtherReply = (text: string, id: string, reply: string): string =>
  text.replace(
    '"replies": [',
    `"replies": [{ "id": "${id}", "timeUtc": "2026-12-12T01:00:00.000Z", "author": { "name": "suzuki", "kind": "person" }, "message": { "text": "${reply}" } },`
  )

test.use({ files: run, settings: { "comments.collapseOnResolve": false } })

test("「Close as Not Planned」は、返信欄に理由を書くまで結果ファイルを変えず、理由を書くと、理由を残して予定なしとしてクローズする", async ({
  workbench,
  workspace
}) => {
  const { view, thread } = await workbench.openSingleFinding(/^main\.c/u, MESSAGE)
  const close = thread.getByRole("button", { name: "Close as Not Planned" })

  await test.step("返信欄が空の間は押せず、空白だけの理由では理由を求める", async () => {
    const before = await readFile(await resultFile(workspace), "utf8")

    await workbench.reply(thread, "")
    await expect(close).toBeDisabled()
    await expect(thread.getByRole("button", { name: /^Reply \(/u })).toBeDisabled()
    await expect(thread.getByRole("button", { name: "Close as Completed" })).toBeEnabled()

    await workbench.type(" ")
    await close.click()
    await expect(workbench.notification(/Write the reason for closing as not planned\./u)).toBeVisible()
    expect(await readFile(await resultFile(workspace), "utf8")).toBe(before)
  })

  await test.step("理由を書いて押すと、結果ファイルに理由が残り、スレッドが予定なしとしてクローズされる", async () => {
    await workbench.rewriteReply(thread, "テスト用のコードなので対象外。")
    await close.click()

    await expect(thread.getByText("テスト用のコードなので対象外。")).toBeVisible()
    await expect(thread.getByText("Closed as not planned", { exact: true })).toBeVisible()
    await expect(thread.getByRole("button", { name: "Reopen" })).toBeVisible()
    await expect(close).toHaveCount(0)
    await expect(workbench.treeItem(view, /0 need action · src · 1 finding in 1 file/u)).toBeVisible()
    expect(await savedResult(workspace)).toStrictEqual({ reasons: ["テスト用のコードなので対象外。"], replies: [{ state: "not_planned" }] })
  })
})

test("書きかけの返信があるうちに他の人の返信が結果ファイルに入っても、スレッドは1つのままで、書きかけの返信が消えない", async ({
  workbench,
  workspace
}) => {
  const { thread } = await workbench.openSingleFinding(/^main\.c/u, MESSAGE)
  const file = await resultFile(workspace)

  await workbench.reply(thread, "書きかけの返信")
  await writeFile(file, withReply(await readFile(file, "utf8"), "別の人の返信。"))

  await expect(workbench.commentThread(MESSAGE).getByText("別の人の返信。")).toBeVisible()
  await expect(workbench.commentThread(MESSAGE).getByText("書きかけの返信")).toBeVisible()
  await expect(workbench.commentThreads).toHaveCount(1)
})

test("自分の返信を編集すると、「Edit history ▾」の一覧からその時点の文を選んで見られ、編集中にほかの人の返信が入っても書きかけの文が消えない", async ({
  workbench,
  workspace
}) => {
  const { thread } = await workbench.openSingleFinding(/^main\.c/u, MESSAGE)
  const file = await resultFile(workspace)
  const mine = workbench.comment(thread, userInfo().username)

  await workbench.reply(thread, "仕様どうり<br>$(check)です。")
  await thread.getByRole("button", { name: "Close as Not Planned" }).click()
  await expect(mine.getByText("仕様どうり<br>$(check)です。")).toBeVisible()

  await test.step("「Cancel」を押すと、書きかけの文を捨てて元の文に戻す", async () => {
    await workbench.rewriteComment(mine, "捨てる文")
    await mine.getByRole("button", { name: "Cancel" }).dispatchEvent("click")
    await expect(mine.getByText("仕様どうり<br>$(check)です。")).toBeVisible()
    await expect(mine.getByText("捨てる文")).toHaveCount(0)
  })

  await test.step("文を空にして「Update Comment」を押すと、保存せずに編集を続けられる", async () => {
    await workbench.rewriteComment(mine, "")
    await mine.getByRole("button", { name: /^Update Comment/u }).dispatchEvent("click")
    await expect(workbench.notification(/Write the reason for closing as not planned\./u)).toBeVisible()
    await expect(mine.locator(".edit-textarea")).toBeVisible()
    await mine.getByRole("button", { name: "Cancel" }).dispatchEvent("click")
    await expect(mine.getByText("仕様どうり<br>$(check)です。")).toBeVisible()
  })

  await test.step("編集中は返信欄を隠し、ほかの人の返信が入っても、書きかけの文が残る", async () => {
    await workbench.rewriteComment(mine, "仕様どおりです。")
    await expect(thread.locator(".comment-form-container")).toBeHidden()
    await writeFile(file, withOtherReply(await readFile(file, "utf8"), "4b3c2d1e-0f9a-4b8c-9d7e-6f5a4b3c2d1e", "別の人の返信。"))
    const other = workbench.comment(thread, "別の人の返信。")
    await expect(other).toBeVisible()
    await expect(mine.getByText("仕様どおりです。")).toBeVisible()
    await expect(workbench.editButton(other)).toHaveCount(0)
  })

  const edited = mine.getByRole("link", { name: "Edit history ▾" })
  const close = mine.getByRole("link", { name: "Edit history ▴" })
  const showLatest = mine.getByRole("link", { name: "Show latest version" })
  const selectable = mine.getByRole("link", { name: /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/u })

  await test.step("「Update Comment」を押すと、新しい文を保存して「Edit history ▾」を出す", async () => {
    await mine.getByRole("button", { name: /^Update Comment/u }).dispatchEvent("click")
    await expect(mine.getByText("仕様どおりです。")).toBeVisible()
    await expect(edited).toBeVisible()
    expect(await savedResult(workspace)).toStrictEqual({ reasons: ["仕様どおりです。"], replies: [{}, { state: "not_planned" }] })
  })

  await test.step("「Edit history ▾」で一覧を開いて日時を選ぶと、一覧は開いたまま、その時点の文に変わる", async () => {
    await edited.dispatchEvent("click")
    await expect(mine.getByText("仕様どおりです。")).toBeVisible()
    await selectable.dispatchEvent("click")
    await expect(mine.getByText("仕様どうり<br>$(check)です。")).toBeVisible()
    await expect(close).toBeVisible()
  })

  await test.step("一覧を閉じても選んだ文が残り、ほかの人の返信が入っても変わらず、「Show latest version」で新しい文に戻る", async () => {
    await close.dispatchEvent("click")
    await expect(selectable).toHaveCount(0)
    await writeFile(file, withOtherReply(await readFile(file, "utf8"), "5c4d3e2f-1a0b-4c9d-8e8f-7a6b5c4d3e2f", "後から入った返信。"))
    await expect(thread.getByText("後から入った返信。")).toBeVisible()
    await expect(mine.getByText("仕様どうり<br>$(check)です。")).toBeVisible()
    await showLatest.dispatchEvent("click")
    await expect(mine.getByText("仕様どおりです。")).toBeVisible()
    await expect(edited).toBeVisible()
  })

  await test.step("前の文を出している時に「Edit」を押すと、最新の文を編集する", async () => {
    await edited.dispatchEvent("click")
    await selectable.dispatchEvent("click")
    await expect(mine.getByText("仕様どうり<br>$(check)です。")).toBeVisible()
    await workbench.editButton(mine).dispatchEvent("click")
    await expect(mine.locator(".edit-textarea").getByText("仕様どおりです。")).toBeVisible()
  })
})

const closeAsCompleted = async (workbench: Workbench, view: Locator, text: string): Promise<void> => {
  const thread = workbench.commentThread(MESSAGE)
  await workbench.reply(thread, text)
  await thread.getByRole("button", { name: "Close as Completed" }).click()
  await expect(workbench.treeItem(view, /0 need action ·/u)).toBeVisible()
}

test("返信欄が空でも「Close as Completed」でクローズでき、「Reopen」で再オープンでき、書いてクローズすると、その文が残る", async ({
  workbench,
  workspace
}) => {
  const { view, thread } = await workbench.openSingleFinding(/^main\.c/u, MESSAGE)
  const closed = thread.getByText("Closed as completed", { exact: true })

  await test.step("返信欄を空のまま「Close as Completed」を押すとクローズする", async () => {
    await closeAsCompleted(workbench, view, "")
    await expect(closed).toBeVisible()
  })

  await test.step("見出しの「Reopen」で再オープンできる", async () => {
    await thread.getByRole("button", { name: "Reopen" }).dispatchEvent("click")
    await expect(workbench.treeItem(view, /1 needs action ·/u)).toBeVisible()
    await expect(thread.getByText("Reopened", { exact: true })).toBeVisible()
    expect(await savedResult(workspace)).toStrictEqual({ reasons: [], replies: [{ state: "completed" }, { state: "open" }] })
  })

  await test.step("返信欄に書いて「Close as Completed」を押すと、その文がクローズのコメントとして残る", async () => {
    await closeAsCompleted(workbench, view, "名前をcountに直した。")
    await expect(closed).toHaveCount(2)
    await expect(closed.nth(1)).toBeVisible()
    await expect(thread.getByText("名前をcountに直した。")).toBeVisible()
    expect(await savedResult(workspace)).toStrictEqual({
      reasons: [],
      replies: [{ state: "completed" }, { state: "open" }, { state: "completed" }]
    })
    expect(await readFile(await resultFile(workspace), "utf8")).toContain("名前をcountに直した。")
  })
})

test.describe("履歴フォルダをファイルの監視から除外する", { lock: "clipboard" }, () => {
  test.use({ settings: { "comments.collapseOnResolve": false, "files.watcherExclude": { "**/.review-history/**": true } } })

  test("実行の右クリックで結果をクリップボードにコピーし、書き足した結果を取り込むと、すぐに一覧に出る", async ({
    editor,
    workbench,
    workspace
  }) => {
    const { view } = await workbench.openSingleFinding(/^main\.c/u, MESSAGE)
    const runItem = workbench.treeItem(view, /1 finding in 1 file/u)

    await workbench.contextMenu(runItem, "Copy Review Result")
    await expect(workbench.notification(/Copied the review result/u)).toBeVisible()

    const copied = await editor.app.evaluate(({ clipboard }: ElectronClipboard) => clipboard.readText())
    expect(copied).toBe(await readFile(await resultFile(workspace), "utf8"))

    const answered = copied.replace(
      '"suppressions": []',
      '"suppressions": [{ "kind": "external", "status": "accepted", "justification": "対象外。" }], "properties": { "reviewRun": { "replies": [{ "id": "7e6d5c4b-3a29-4180-9f7e-6d5c4b3a2918", "timeUtc": "2026-12-14T01:02:03Z", "author": { "name": "tanaka", "kind": "person" }, "message": { "text": "対象外。" }, "state": "not_planned" }] } }'
    )

    await writeClipboard(editor, answered)
    await workbench.contextMenu(runItem, "Import Replies from Clipboard")

    await expect(workbench.notification(/Imported 1 reply\. 0 findings still need action\./u)).toBeVisible()
    await expect(workbench.treeItem(view, /0 need action ·/u)).toBeVisible()
    expect(await savedResult(workspace)).toStrictEqual({ reasons: ["対象外。"], replies: [{ state: "not_planned" }] })
  })
})

test.describe("返信の直後に取り込む", { lock: "clipboard" }, () => {
  test("返信を書いてすぐに別の結果ファイルの返信を取り込むと、どちらの返信も結果ファイルに残る", async ({
    editor,
    workbench,
    workspace
  }) => {
    const { view, thread } = await workbench.openSingleFinding(/^main\.c/u, MESSAGE)
    const runItem = workbench.treeItem(view, /1 finding in 1 file/u)
    const answered = withReply(await readFile(await resultFile(workspace), "utf8"), "取り込む返信。")

    await writeClipboard(editor, answered)
    await workbench.reply(thread, "名前を直した。")
    await thread.getByRole("button", { name: "Close as Completed" }).click()
    await workbench.contextMenu(runItem, "Import Replies from Clipboard")

    await expect(workbench.notification(/Imported 1 reply\. 0 findings still need action\./u)).toBeVisible()
    await expect(workbench.commentThread(MESSAGE).getByText("取り込む返信。")).toBeVisible()
    await expect(workbench.commentThread(MESSAGE).getByText("名前を直した。")).toBeVisible()
    expect(await savedResult(workspace)).toStrictEqual({ reasons: [], replies: [{}, { state: "completed" }] })
  })
})

const replyAndExpectNothingRemoved = async (workbench: Workbench, thread: Locator, tab: Locator): Promise<void> => {
  const removed = await workbench.recordRemovedTabsAndExplorerRows()

  await workbench.reply(thread, "直した。")
  await thread.getByRole("button", { name: "Close as Completed" }).click()

  await expect(workbench.commentThread(MESSAGE).getByText("Closed as completed", { exact: true })).toBeVisible()
  await expect(tab).toBeVisible()
  await delay(WATCHER_SETTLE_MS)
  expect(await removed()).toStrictEqual([])
}

test.describe("結果ファイルを開いたまま返信する", () => {
  test.use({ settings: { "comments.collapseOnResolve": false, "workbench.editor.enablePreview": false } })

  test("返信しても、結果ファイルの概要のタブとエクスプローラーの行が一度も消えない", async ({ workbench }) => {
    const view = await workbench.openHistory()
    const runItem = workbench.treeItem(view, /1 needs action · src · 1 finding in 1 file/u)
    await workbench.openRunOverview(view, /1 needs action · src · 1 finding in 1 file/u)
    await workbench.openRunFile(view, /1 needs action · src · 1 finding in 1 file/u, /^main\.c/u)
    const thread = workbench.commentThread(MESSAGE)
    await expect(thread).toBeVisible()
    await runItem.hover()
    await runItem.getByRole("button", { name: "Reveal in Explorer" }).click()
    const explorerRow = workbench.explorerRow(/\.reviewdesk\.sarif$/u)
    await expect(explorerRow).toBeVisible()

    await replyAndExpectNothingRemoved(workbench, thread, workbench.editorTab(/\.reviewdesk\.sarif/u))
    await expect(explorerRow).toBeVisible()
  })

  test("結果ファイルをテキストエディタで開いたまま返信しても、タブが一度も消えない", async ({ workbench }) => {
    const view = await workbench.openHistory()
    const overview = await workbench.openRunOverview(view, /1 needs action · src · 1 finding in 1 file/u)
    await expect(overview.getByText("src/main.c")).toBeVisible()
    const tab = workbench.editorTab(/\.reviewdesk\.sarif/u)
    await workbench.reopenActiveEditorWith("Text Editor")
    await expect(workbench.activeEditorText).toContainText('"version": "2.1.0"')

    await workbench.openRunFile(view, /1 needs action · src · 1 finding in 1 file/u, /^main\.c/u)
    const thread = workbench.commentThread(MESSAGE)
    await expect(thread).toBeVisible()

    await replyAndExpectNothingRemoved(workbench, thread, tab)
    await tab.click()
    await expect(workbench.activeEditorText).toContainText('"version": "2.1.0"')
  })
})
