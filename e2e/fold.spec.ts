import { expect, test } from "./fixtures.ts"
import { reviewedWorkspace } from "./review-runs.ts"

const sixtyLines = Array.from({ length: 60 }, (_, at) => `int value_${at + 1};\n`).join("")

const LINE_10 = "10行目の指摘。"
const LINE_50 = "50行目の指摘。"

const files = await reviewedWorkspace({
  files: {
    "review-criteria/naming.md": "---\nshortDescription: 命名規則\nfullDescription: 変数名が役割を表すかを見る。\n---\n# 命名規則\n",
    "src/long.c": sixtyLines,
    "src/pair.c": sixtyLines,
    "src/scope.c": `void outer() {\n${sixtyLines.replaceAll("int", "  int")}}\n`,
    "src/short.c": "int tmp2;\n"
  },
  targets: ["src"],
  findings: {
    "review-criteria/naming.md": [
      { file: "src/long.c", startLine: 60, message: "value_60は役割が読み取れない。" },
      { file: "src/pair.c", startLine: 10, message: LINE_10 },
      { file: "src/pair.c", startLine: 50, message: LINE_50 },
      { file: "src/scope.c", startLine: 40, message: "value_39は役割が読み取れない。" },
      { file: "src/short.c", startLine: 1, message: "tmp2は役割が読み取れない。" }
    ]
  }
})

const RUN = /5 findings in 4 files/u

test.use({ files })

test("指摘の無い部分は、最初に開いた時だけ畳まれ、開いた部分は、別のファイルから戻っても、読み込み直しても開いたままになる", async ({
  workbench
}) => {
  const view = await workbench.openHistory()
  const longFile = workbench.treeItem(view, /^long\.c/u)
  const code = workbench.activeEditorText

  const expectOpenedTop = async (): Promise<void> => {
    await expect(code.getByText("int value_1;")).toBeInViewport()
    await expect(code).toContainText("int value_4;")
    await expect(workbench.collapsedFolds).toHaveCount(0)
    await workbench.expectUnfoldedBackground(true)
  }

  const openShortFile = async (): Promise<void> => {
    await workbench.treeItem(view, /^short\.c/u).click()
    await expect(code).toContainText("int tmp2;")
    await expect(workbench.collapsedFolds).toHaveCount(0)
  }

  const reopenLongFileTwice = async (): Promise<void> => {
    for (let time = 0; time < 2; time += 1) {
      await openShortFile()
      await longFile.click()
      await expectOpenedTop()
    }
  }

  await test.step("指摘の行と、その前の3行を残して、畳んだ行数を出す", async () => {
    await workbench.openRunFile(view, RUN, /^long\.c/u)
    await expect(workbench.collapsedFolds).toHaveCount(1)
    await workbench.expectFoldBand("int value_1;", "56 hidden lines")
    await workbench.expectUnfoldedBackground(false)
    await expect(code).toContainText("int value_57;")
    await expect(code).toContainText("int value_60;")
    await expect(code).not.toContainText("int value_4;")
    await expect(code).not.toContainText("int value_56;")
  })

  await test.step("畳んだ部分は1回のクリックで開き、背景が灰色になる", async () => {
    await workbench.foldBand("int value_1;").click()
    await expectOpenedTop()
  })

  await test.step("短いファイルは畳まない。戻っても、開いた部分は開いたまま", reopenLongFileTwice)

  await test.step("ダブルクリックで初めて開いても、文字は選ばれない", async () => {
    await workbench.treeItem(view, /^pair\.c/u).dblclick()
    await workbench.expectFoldBand("int value_1;", "6 hidden lines")
    await expect(workbench.selectedText).toHaveCount(0)
  })

  await test.step("関数の中の指摘は見えたままで、先頭の行を畳んでも、上に固定される行には関数の名前が出る", async () => {
    await workbench.treeItem(view, /^scope\.c/u).click()
    await workbench.expectFoldBand("void outer() {", "36 hidden lines")
    await expect(code).toContainText("int value_39;")
    await workbench.scrollDown()
    await expect(workbench.stickyLine.getByText("void")).toBeInViewport()
    await expect(workbench.stickyLine.getByText("void")).toHaveCSS("opacity", "1")
    await workbench.treeItem(view, /^pair\.c/u).click()
  })

  await test.step("前後の指摘に移動しても、指摘の無い部分は畳まれたまま", async () => {
    await expect(code).toContainText("int value_7;")
    await expect(code).not.toContainText("int value_6;")
    await workbench.commentThread(LINE_10).getByRole("button", { name: "Go to Next Finding" }).click()
    await expect(workbench.commentThread(LINE_50).locator(":focus")).toHaveCount(1)
    await expect(async () => {
      await workbench.scrollUp()
      await expect(code).toContainText("int value_13;", { timeout: 1000 })
    }).toPass()
    await expect(code).toContainText("int value_47;")
    await expect(code).not.toContainText("int value_46;")
    await longFile.click()
    await expectOpenedTop()
  })

  await test.step("ウィンドウを読み込み直して、一覧から選び直しても、開いた部分は開いたまま", async () => {
    await workbench.reloadWindow()
    await expectOpenedTop()
    await workbench.openRunFile(view, RUN, /^long\.c/u)
    await reopenLongFileTwice()
  })
})
