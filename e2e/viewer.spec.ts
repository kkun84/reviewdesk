import { expect, test } from "./fixtures.ts"
import type { ViewerPage } from "./pages/viewer-page.ts"
import { reviewedWorkspace } from "./review-runs.ts"

const ERROR = "tmp2は役割が読み取れない。"
const WARNING = "戻り値の意味が分からない。"
const NOTE = "引数を取らないことをvoidで書ける。"
const RENAMED = "関数の名前が長い。"
const UNUSED = "使われていない。"

const files = await reviewedWorkspace({
  files: {
    "review-criteria/naming.md": "---\nshortDescription: 命名規則\nfullDescription: 変数名が役割を表すかを見る。\n---\n# 命名規則\n",
    "review-criteria/input.md": "---\nshortDescription: 入力検証\nfullDescription: 入力を確かめているかを見る。\n---\n# 入力検証\n",
    "v2/app/main.c": "int main() {\n  int tmp2 = 0;\n  return tmp2;\n}\n",
    "v2/app/util.c": "int long_name;\nint unused;\n"
  },
  diff: {
    before: { "app/main.c": "int main(void) {\n  int old = 0;\n  return old;\n}\n", "app/helper.c": "int name;\n" },
    changes: {
      before: { repositoryUri: "https://github.com/example/app.git", revisionId: "a1b2c3d", label: "main" },
      after: { folder: "v2" },
      changes: [
        { status: "modified", before: "app/main.c", after: "app/main.c" },
        { status: "renamed", before: "app/helper.c", after: "app/util.c" }
      ]
    },
    patch:
      "--- app/main.c\n+++ app/main.c\n@@ -1,4 +1,4 @@\n-int main(void) {\n-  int old = 0;\n-  return old;\n+int main() {\n+  int tmp2 = 0;\n+  return tmp2;\n }\n--- app/helper.c\n+++ app/util.c\n@@ -1 +1,2 @@\n-int name;\n+int long_name;\n+int unused;\n"
  },
  findings: {
    "review-criteria/naming.md": [
      { file: "app/main.c", startLine: 1, level: "note", message: NOTE },
      {
        file: "app/main.c",
        startLine: 2,
        startColumn: 7,
        endColumn: 11,
        level: "error",
        message: ERROR,
        fix: { description: "名前をcountにする", lines: ["  int count = 0;"] }
      },
      { file: "app/main.c", startLine: 3, level: "warning", message: WARNING },
      { file: "app/util.c", startLine: 1, message: RENAMED },
      { file: "app/util.c", startLine: 2, message: UNUSED }
    ]
  },
  unfinishedCriteria: ["review-criteria/input.md"]
})

const result = Object.entries(files).find(([path]) => path.endsWith(".reviewdesk.sarif"))?.[1] ?? ""

const LONG_NAME = `${"long_file_name_".repeat(15)}.reviewdesk.sarif`

const expectWrapped = async (viewer: ViewerPage, role: "alert" | "status"): Promise<void> => {
  await expect(viewer.notice(role, LONG_NAME)).toBeVisible()
  expect(
    await viewer.hiddenWidth(),
    "長いファイル名が折り返されず、画面が横に広がった。名前を出す要素に、min-width: 0とoverflow-wrap: anywhereを書く"
  ).toBe(0)
}

const expectReadable = async (viewer: ViewerPage): Promise<void> => {
  expect(
    await viewer.lowContrasts(),
    "文字と背景のコントラスト比が4.5に届かないか、透けた色なので測れない。src/entrypoints/web/viewer.htmlで、その文字か背景の色を変える"
  ).toStrictEqual([])
}

test("HTMLのビューアは、明暗のどちらの配色でも、行にマウスを重ねても、文字と背景のコントラスト比が4.5以上で、狭い画面で長いファイル名を折り返す", async ({
  viewer
}) => {
  await test.step("読めないファイルを開いた時の通知", async () => {
    await viewer.chooseFile("Choose a Result File to Open", LONG_NAME, "{}")
    await expectWrapped(viewer, "alert")
    await expectReadable(viewer)
  })

  await test.step("増えた行と減った行、指摘の3つの重さ、修正案、終わっていない観点", async () => {
    await viewer.chooseFile("Choose a Result File to Open", "short.reviewdesk.sarif", result)
    await viewer.showCriteria()
    await expectReadable(viewer)
  })

  await test.step("完了と予定なしでクローズした指摘と、全ての指摘をクローズしたファイルの行の✓", async () => {
    await viewer.enterAuthor("suzuki")
    await viewer.showFile("util.c")
    await viewer.close(RENAMED, "Close as Completed")
    await viewer.writeReply(UNUSED, "次の変更で使う。")
    await viewer.close(UNUSED, "Close as Not Planned")
    await expectReadable(viewer)

    await viewer.showFile("main.c")
    await expectReadable(viewer)
  })

  await test.step("返信を取り込んだ時の通知", async () => {
    await viewer.chooseFile("Import Replies from Another Result File", LONG_NAME, result)
    await expectWrapped(viewer, "status")
    await expectReadable(viewer)
  })

  await test.step("書きかけの返信を消して別の結果を開くかの確認", async () => {
    await viewer.writeReply(ERROR, "draft")
    await viewer.chooseFile("Open Another Review Result", LONG_NAME, result)
    await expectWrapped(viewer, "alert")
    await expectReadable(viewer)
  })
})
