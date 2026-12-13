import { rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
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

test("指摘の行を書き換えると、スレッドの見出しに「Outdated」が出る", async ({ workbench, workspace }) => {
  const { thread } = await workbench.openSingleFinding(/^main\.c/u, MESSAGE)
  await expect(thread.getByText("命名規則", { exact: true })).toBeVisible()

  await writeFile(join(workspace, "src/main.c"), SOURCE.replace("tmp2 = 0", "count = 0"))

  await expect(thread.getByText("命名規則 · Outdated", { exact: true })).toBeVisible()
})

test("ファイルを消すと「Outdated (file deleted)」が出て、「Open Current File」が無くなる", async ({ workbench, workspace }) => {
  const { thread } = await workbench.openSingleFinding(/^main\.c/u, MESSAGE)
  await expect(thread.getByRole("button", { name: "Open Current File" })).toBeVisible()

  await rm(join(workspace, "src/main.c"))

  await expect(thread.getByText("命名規則 · Outdated (file deleted)", { exact: true })).toBeVisible()
  await expect(thread.getByRole("button", { name: "Open Current File" })).toHaveCount(0)
})

test("上に行を足しただけなら古い指摘にならず、「Open Current File」でずれた先の行を開く", async ({ editor, workbench, workspace }) => {
  const { thread } = await workbench.openSingleFinding(/^main\.c/u, MESSAGE)

  await writeFile(join(workspace, "src/main.c"), `#include <stdio.h>\n${SOURCE}`)
  await thread.getByRole("button", { name: "Open Current File" }).click()

  await expect(workbench.activeEditorText).toContainText("#include <stdio.h>")
  await expect(editor.window.locator(".statusbar").getByText(/^Ln 3, Col 1$/u)).toBeVisible()
})
