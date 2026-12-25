import { expect, test } from "./fixtures.ts"
import { reviewedWorkspace } from "./review-runs.ts"

const files = await reviewedWorkspace({
  files: {
    "review-criteria/naming.md": "---\nshortDescription: 命名規則\nfullDescription: 変数名が役割を表すかを見る。\n---\n# 命名規則\n",
    "src/main.c": "int tmp2;\n",
    "src/util.c": "int tmp3;\n"
  },
  targets: ["src"],
  findings: {
    "review-criteria/naming.md": [
      { file: "src/main.c", startLine: 1, message: "tmp2は役割が読み取れない。" },
      { file: "src/util.c", startLine: 1, message: "tmp3は役割が読み取れない。" }
    ]
  }
})

const result = Object.entries(files).find(([path]) => path.endsWith(".reviewdesk.sarif"))?.[1] ?? ""

const MINIMUM_CONTRAST = 4.5

test.use({ openFolder: false })

test("HTMLのビューアのファイルの一覧は、明暗のどちらの配色でも、選んだ行とマウスを重ねた行の文字と✓を、背景と4.5以上のコントラスト比で出す", async ({
  viewer
}) => {
  await viewer.show(result)
  await viewer.enterAuthor("suzuki")
  await viewer.closeFinding()

  for (const colorScheme of ["light", "dark"] as const) {
    await viewer.useColorScheme(colorScheme)

    for (const selected of ["main.c", "util.c"]) {
      await viewer.selectFile(selected)

      for (const pointed of ["main.c", "util.c"]) {
        await viewer.pointAtFile(pointed)
        const contrasts = await viewer.fileRowContrasts()

        expect(contrasts.map(({ text }) => text)).toContain("✓")
        expect
          .soft(
            contrasts.filter(({ ratio }) => ratio < MINIMUM_CONTRAST),
            `配色は${colorScheme}、選んだ行は${selected}、マウスを重ねた行は${pointed}`
          )
          .toStrictEqual([])
      }
    }
  }
})
