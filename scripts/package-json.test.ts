import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { DOCUMENT_SCHEME } from "../src/core/document-ref.ts"
import { RESULT_EXTENSIONS } from "../src/core/review-run.ts"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const MenuItem = Schema.Struct({ command: Schema.String, when: Schema.optional(Schema.String), group: Schema.optional(Schema.String) })

const PackageJson = Schema.fromJsonString(
  Schema.Struct({
    activationEvents: Schema.Array(Schema.String),
    contributes: Schema.Struct({
      commands: Schema.Array(Schema.Struct({ command: Schema.String })),
      customEditors: Schema.Array(Schema.Struct({ selector: Schema.Array(Schema.Struct({ filenamePattern: Schema.String })) })),
      menus: Schema.Struct({ commandPalette: Schema.Array(MenuItem), "view/item/context": Schema.Array(MenuItem) }),
      keybindings: Schema.optional(Schema.Array(Schema.Struct({ command: Schema.String })))
    })
  })
)

const { activationEvents, contributes } = Schema.decodeSync(PackageJson)(readFileSync(resolve(REPO_ROOT, "package.json"), "utf8"))

describe("コマンドパレット", () => {
  const commands = contributes.commands.map((entry) => entry.command)

  const hidden = new Set(contributes.menus.commandPalette.flatMap((entry) => (entry.when === "false" ? [entry.command] : [])))

  it("拡張機能のコマンドを読み取れる", () => {
    expect(commands).toContain("reviewdesk.openSettings")
  })

  it("拡張機能のコマンドをコマンドパレットに出さない。操作は画面のボタンと設定画面から行う", () => {
    expect(commands.filter((command) => !hidden.has(command))).toStrictEqual([])
  })

  it("キーボードショートカットを割り当てない", () => {
    expect(contributes.keybindings).toBeUndefined()
  })
})

const rowItems = contributes.menus["view/item/context"]

const isInline = ({ group }: typeof MenuItem.Type): boolean => group?.startsWith("inline") === true

const inRightClickMenu = ({ command, when }: typeof MenuItem.Type): boolean =>
  rowItems.some((item) => !isInline(item) && item.command === command && item.when === when)

describe("ツリーの行のボタン", () => {
  it("同じ操作を、右クリックのメニューにも置く", () => {
    const buttons = rowItems.filter((item) => isInline(item))

    expect(buttons).not.toStrictEqual([])
    expect(
      buttons.filter((button) => !inRightClickMenu(button)),
      "行のボタンにはキーボードで移れず、マウスを置くまで見えない。commandとwhenが同じで、groupがinlineでない項目をview/item/contextに足す"
    ).toStrictEqual([])
  })
})

describe("コードと同じ値を書く所", () => {
  it("カスタムエディタは、結果ファイルの全ての拡張子だけを開く", () => {
    expect(
      contributes.customEditors.flatMap(({ selector }) => selector.map(({ filenamePattern }) => filenamePattern)),
      "customEditorsのfilenamePatternを、src/core/review-run.tsのRESULT_EXTENSIONSに合わせる"
    ).toStrictEqual(RESULT_EXTENSIONS.map((extension) => `*${extension}`))
  })

  it("レビュー時点のファイルのタブを復元する時に、拡張機能を起動する", () => {
    expect(
      activationEvents,
      "VS Codeは、再起動や再読み込みの後に、onStartupFinishedを待たずにタブを復元する。onFileSystemが無いと、FileSystemProviderの登録より先に開かれて失敗する"
    ).toContain(`onFileSystem:${DOCUMENT_SCHEME}`)
  })
})
