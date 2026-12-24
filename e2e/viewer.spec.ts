import { expect, test } from "./fixtures.ts"
import type { ViewerPage } from "./pages/viewer-page.ts"
import { singleFindingWorkspace } from "./review-runs.ts"

const files = await singleFindingWorkspace("tmp2は役割が読み取れない。")
const result = Object.entries(files).find(([path]) => path.endsWith(".reviewdesk.sarif"))?.[1] ?? ""

const LONG_NAME = `${"long_file_name_".repeat(15)}.reviewdesk.sarif`

const expectWrapped = async (viewer: ViewerPage, role: "alert" | "status"): Promise<void> => {
  await expect(viewer.notice(role, LONG_NAME)).toBeVisible()
  expect(
    await viewer.hiddenWidth(),
    "長いファイル名が折り返されず、画面が横に広がった。名前を出す要素に、min-width: 0とoverflow-wrap: anywhereを書く"
  ).toBe(0)
}

test("HTMLのビューアは、狭い画面で長いファイル名を通知と確認に出しても折り返し、画面を横に広げない", async ({ viewer }) => {
  await test.step("読めないファイルを開いた時の通知", async () => {
    await viewer.chooseFile("Choose a Result File to Open", LONG_NAME, "{}")
    await expectWrapped(viewer, "alert")
  })

  await test.step("返信を取り込んだ時の通知", async () => {
    await viewer.chooseFile("Choose a Result File to Open", "short.reviewdesk.sarif", result)
    await viewer.chooseFile("Import Replies from Another Result File", LONG_NAME, result)
    await expectWrapped(viewer, "status")
  })

  await test.step("書きかけの返信を消して別の結果を開くかの確認", async () => {
    await viewer.writeReply("draft")
    await viewer.chooseFile("Open Another Review Result", LONG_NAME, result)
    await expectWrapped(viewer, "alert")
  })
})
