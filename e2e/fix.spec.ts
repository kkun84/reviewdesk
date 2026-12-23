import { readFile, writeFile } from "node:fs/promises"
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
  findings: {
    naming: [
      {
        file: "src/main.c",
        startLine: 2,
        endLine: 3,
        message: MESSAGE,
        fix: { description: "名前をcountにする", lines: ["  int count = 0;", "  return count;"] }
      }
    ]
  }
})

test.use({ files: run })

test("指摘のコメントに修正案の差分が出て、指摘の行がレビューの後に変わっている間は適用のボタンが消え、元に戻すと今のファイルに適用できる", async ({
  workbench,
  workspace
}) => {
  const { thread } = await workbench.openSingleFinding(/^main\.c/u, MESSAGE)
  const apply = thread.getByRole("button", { name: "Apply Suggested Change" })
  const file = join(workspace, "src/main.c")

  await test.step("修正案の説明と、指摘の行を置き換える差分が出る", async () => {
    await expect(thread.getByText("Suggested change: 名前をcountにする")).toBeVisible()
    await expect(thread.getByText("-  int tmp2 = 0;")).toBeVisible()
    await expect(thread.getByText("+  return count;")).toBeVisible()
    await expect(apply).toBeVisible()
  })

  await test.step("指摘の行がレビューの後に変わっている間は、修正案を適用するボタンを出さない", async () => {
    await writeFile(file, SOURCE.replace("tmp2 = 0", "n = 0"))
    await expect(apply).toHaveCount(0)
    await expect(thread).toBeVisible()
    await writeFile(file, SOURCE)
    await expect(apply).toBeVisible()
  })

  await test.step("「Apply Suggested Change」で今のファイルの指摘の行を置き換え、保存せずに開く", async () => {
    await apply.click()
    await expect(workbench.activeEditorText).toContainText("int count = 0;")
    await expect(workbench.activeEditorText).toContainText("return count;")
    expect(await readFile(file, "utf8")).toBe(SOURCE)
  })
})
