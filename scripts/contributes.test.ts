import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { FINDING_STATES } from "../src/core/finding-response.ts"
import { RESULT_EXTENSIONS } from "../src/core/review-run.ts"
import { COMMENT_CONTROLLER, RUN_ROW, SCHEME, THREAD_MARKS } from "../src/layers/vscode/contribution-names.ts"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const MenuItem = Schema.Struct({ command: Schema.String, when: Schema.String, group: Schema.optional(Schema.String) })

const PackageJson = Schema.fromJsonString(
  Schema.Struct({
    activationEvents: Schema.Array(Schema.String),
    contributes: Schema.Struct({
      commands: Schema.Array(Schema.Struct({ command: Schema.String })),
      customEditors: Schema.Array(Schema.Struct({ selector: Schema.Array(Schema.Struct({ filenamePattern: Schema.String })) })),
      menus: Schema.Record(Schema.String, Schema.Array(MenuItem)),
      configurationDefaults: Schema.optional(Schema.Unknown)
    })
  })
)

const { activationEvents, contributes } = Schema.decodeSync(PackageJson)(readFileSync(resolve(REPO_ROOT, "package.json"), "utf8"))

const shownItems = Object.entries(contributes.menus).flatMap(([menu, items]) => (menu === "commandPalette" ? [] : items))

const rowItems = contributes.menus["view/item/context"] ?? []

const OPENED_BY_CLICK = { ツリーの行: "reviewdesk.open", 概要の観点の名前: "reviewdesk.openOverviewCriterion" }

const isInline = (item: typeof MenuItem.Type): boolean => item.group?.startsWith("inline") === true

const inRightClickMenu = (button: typeof MenuItem.Type): boolean =>
  rowItems.some((item) => !isInline(item) && item.command === button.command && item.when === button.when)

const comparedWith = (key: string): ReadonlyArray<string> => {
  const comparison = new RegExp(`\\b${key} (?:== (\\w+)|=~ /(.*?)/(?: |$))`, "gu")

  const words = shownItems.flatMap(({ when }) =>
    [...when.matchAll(comparison)].flatMap((found) => (found[1] ?? found[2] ?? "").replaceAll(String.raw`\b`, "").match(/\w+/gu) ?? [])
  )

  return [...new Set(words)].toSorted()
}

describe("コマンドを出すメニュー", () => {
  it("全てのコマンドを、画面のボタン、右クリックのメニュー、クリックで開く行か名前のどれかから動かせる", () => {
    const shown = new Set([...Object.values(OPENED_BY_CLICK), ...shownItems.map((item) => item.command)])

    expect(
      contributes.commands.filter(({ command }) => !shown.has(command)),
      "コマンドパレットには出さないので、メニューに無いコマンドは利用者が動かせません。package.jsonのcontributes.menusに足します"
    ).toStrictEqual([])
  })

  it("ツリーの行に出すボタンの操作は、右クリックのメニューにもある", () => {
    const buttons = rowItems.filter((item) => isInline(item))

    expect(buttons.length).toBeGreaterThan(0)
    expect(
      buttons.filter((button) => !inRightClickMenu(button)),
      "ツリーの行のボタンは、マウスを行に重ねるまで見えず、気付かれません。同じcommandとwhenで、groupがinlineでない項目もview/item/contextに足します"
    ).toStrictEqual([])
  })
})

describe("package.jsonとコードの両方に書く名前", () => {
  it("カスタムエディタは、結果ファイルの全ての拡張子を開く", () => {
    expect(
      contributes.customEditors.flatMap(({ selector }) => selector.map(({ filenamePattern }) => filenamePattern)).toSorted(),
      "customEditorsのfilenamePatternを、src/core/review-run.tsのRESULT_EXTENSIONSの全ての拡張子に*を付けたものにします"
    ).toStrictEqual(RESULT_EXTENSIONS.map((extension) => `*${extension}`).toSorted())
  })

  it("レビュー時点のファイルを開いた時に、拡張機能を起動する", () => {
    expect(
      activationEvents,
      "再読み込みで開き直したレビュー時点のファイルは、拡張機能の起動を待たずに読まれます。activationEventsに、SCHEMEのonFileSystemを足します"
    ).toContain(`onFileSystem:${SCHEME}`)
  })

  it.each([
    ["resourceScheme", [SCHEME]],
    ["viewItem", [RUN_ROW]],
    ["commentController", [COMMENT_CONTROLLER]],
    ["commentThread", [...FINDING_STATES, ...THREAD_MARKS]]
  ])("メニューのwhenで%sと比べる語は、コードが付ける語と過不足なく同じ", (key, words) => {
    expect(
      comparedWith(key),
      "コードが付けない語と比べるボタンは、いつも出ません。package.jsonのwhenを、src/layers/vscode/contribution-names.tsとFINDING_STATESの語に合わせ、どのwhenも使わない語は一覧から消します"
    ).toStrictEqual(words.toSorted())
  })
})

describe("VS Codeの設定の既定値", () => {
  it("configurationDefaultsで変えない", () => {
    expect(
      contributes.configurationDefaults,
      "configurationDefaultsの値は、VS CodeがA/Bテストで配る値に上書きされ、利用者によって表示が変わります。src/layers/vscode/comment-style.tsのように、初回起動時にユーザー設定へ書きます"
    ).toBeUndefined()
  })
})
