import { rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { expect, test } from "./fixtures.ts"
import { reviewedWorkspace } from "./review-runs.ts"

const MESSAGE = "tmp2は役割が読み取れない。"
const SOURCE = "int main() {\n  int tmp2 = 0;\n  return tmp2;\n}\n"

const run = await reviewedWorkspace({
  files: {
    "review-criteria/naming.md": "---\nshortDescription: 命名規則\nfullDescription: 変数名が役割を表すかを見る。\n---\n# 命名規則\n",
    "src/main.c": SOURCE
  },
  begin: ["--criteria", "review-criteria", "src"],
  findings: { naming: [{ file: "src/main.c", startLine: 2, startColumn: 7, endColumn: 11, message: MESSAGE }] }
})

test.use({ files: run })

test("指摘の行を書き換えると「Outdated」が出て、元に戻すと消え、ファイルを消すと「Outdated (file deleted)」が出て、「Open Current File」が無くなる", async ({
  workbench,
  workspace
}) => {
  const { thread } = await workbench.openSingleFinding(/^main\.c/u, MESSAGE)
  const openCurrent = thread.getByRole("button", { name: "Open Current File" })
  await expect(thread.getByText("命名規則", { exact: true })).toBeVisible()

  await writeFile(join(workspace, "src/main.c"), SOURCE.replace("tmp2 = 0", "count = 0"))
  await expect(thread.getByText("命名規則 · Outdated", { exact: true })).toBeVisible()
  await expect(openCurrent).toBeVisible()

  await writeFile(join(workspace, "src/main.c"), SOURCE)
  await expect(thread.getByText("命名規則", { exact: true })).toBeVisible()
  await expect(openCurrent).toBeVisible()

  await rm(join(workspace, "src/main.c"))
  await expect(thread.getByText("命名規則 · Outdated (file deleted)", { exact: true })).toBeVisible()
  await expect(openCurrent).toHaveCount(0)
})

const expectShiftedLine = async (window: Page, line: number): Promise<void> => {
  await expect(window.locator(".editor-group-container.active .monaco-editor .view-lines").first()).toContainText("#include <stdio.h>")
  await expect(window.locator(".statusbar").getByText(`Ln ${line}, Col 1`, { exact: true })).toBeVisible()
}

test("上に行を足しただけなら古い指摘にならず、スレッドとエディタの右上の「Open Current File」で、ずれた先の行を開く", async ({
  editor,
  workbench,
  workspace
}) => {
  const { view, thread } = await workbench.openSingleFinding(/^main\.c/u, MESSAGE)
  await writeFile(join(workspace, "src/main.c"), `#include <stdio.h>\n${SOURCE}`)

  await test.step("スレッドのボタンは、指摘の行のずれた先を開く", async () => {
    await thread.getByRole("button", { name: "Open Current File" }).click()
    await expectShiftedLine(editor.window, 3)
  })

  await test.step("エディタの右上のボタンは、カーソルの行のずれた先を、編集できる形で開く", async () => {
    await workbench.treeItem(view, /^main\.c/u).click()
    await expect(thread).toBeVisible()
    await thread.getByRole("button", { name: "Close", exact: true }).click()
    await workbench.activeEditorText.getByText("return tmp2;").click()
    await workbench.editorAction("Open Current File").click()

    await expectShiftedLine(editor.window, 4)
    await workbench.type("EDITED")
    await expect(workbench.activeEditorText).toContainText("EDITED")
  })
})
