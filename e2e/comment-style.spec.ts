import { readFile, writeFile } from "node:fs/promises"
import { expect, test } from "./fixtures.ts"
import { singleFindingWorkspace } from "./review-runs.ts"

const MESSAGE = "tmp2は役割が読み取れない。"

const STYLE_SETTING = "comments.thread.experimental.style"

const run = await singleFindingWorkspace(MESSAGE)

test.use({ files: run, start: "first launch" })

test("初回起動時にコメントをフローティングにし、利用者が設定を消した後の再読み込みでは書き戻さない", async ({ editor, workbench }) => {
  await workbench.openSingleFinding(/^main\.c/u, MESSAGE)
  await expect(workbench.floatingCommentThreads.filter({ hasText: MESSAGE })).toBeVisible()
  const written = await readFile(editor.userSettings, "utf8")
  expect(written).toMatch(/"comments\.thread\.experimental\.style": ?"floating"/u)

  await writeFile(editor.userSettings, written.replace(/,\s*"comments\.thread\.experimental\.style": ?"floating"/u, ""))
  await workbench.reloadWindow()

  await expect(workbench.commentThread(MESSAGE)).toBeVisible()
  await expect(workbench.floatingCommentThreads).toHaveCount(0)
  expect(await readFile(editor.userSettings, "utf8")).not.toContain(STYLE_SETTING)
})

test.describe("利用者がインラインに設定している場合", () => {
  test.use({ settings: { [STYLE_SETTING]: "inline" } })

  test("設定を書き換えず、コメントをインラインで表示する", async ({ editor, workbench }) => {
    await workbench.openSingleFinding(/^main\.c/u, MESSAGE)

    await expect(workbench.floatingCommentThreads).toHaveCount(0)
    expect(await readFile(editor.userSettings, "utf8")).toMatch(/"comments\.thread\.experimental\.style": ?"inline"/u)
  })
})
