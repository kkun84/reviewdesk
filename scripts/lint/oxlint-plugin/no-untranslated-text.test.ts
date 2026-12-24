import { RuleTester } from "oxlint/plugins-dev"
import { describe, it } from "vitest"
import { noUntranslatedText } from "./no-untranslated-text.ts"

Object.assign(RuleTester, { describe, it })

const untranslated = [{ messageId: "untranslated" }]

new RuleTester().run("no-untranslated-text", noUntranslatedText, {
  valid: [
    { name: "訳した文の通知", code: 'vscode.window.showInformationMessage(vscode.l10n.t("Copied"))' },
    { name: "訳した文の件名", code: 'item.command = { command: "reviewdesk.open", title: vscode.l10n.t("Open") }' },
    { name: "注釈を付けて訳す文", code: 'const open = vscode.l10n.t({ message: "Open", comment: "finding state" })' },
    { name: "式と記号だけのテンプレート", code: "const thread = { label: `${level} · ${state}` }" },
    { name: "訳した文を記号でつなぐ", code: 'const row = { label: [vscode.l10n.t("Agent"), state].join(" · ") }' },
    { name: "条件の中の値", code: 'const row = { description: status === "invalid" ? reason : "" }' },
    { name: "画面に出さない値", code: 'const row = { kind: "run", detail: "no such file" }' },
    { name: "項目の名前", code: 'const row = { label: { "in-progress": vscode.l10n.t("Open") }[state] }' },
    {
      name: "ボタンに付ける、画面に出さない値",
      code: 'vscode.window.showWarningMessage(message, { title: vscode.l10n.t("Open"), command: "reviewdesk.open" })'
    },
    { name: "モーダルの指定", code: "vscode.window.showWarningMessage(message, { modal: true, detail }, action)" }
  ],
  invalid: [
    { name: "日本語の通知", code: 'vscode.window.showInformationMessage("コピーしました")', errors: untranslated },
    { name: "通知を包む関数", code: 'notify("コピーしました")', errors: untranslated },
    { name: "確認を包む関数", code: 'confirm(message, detail, "Delete")', errors: untranslated },
    { name: "通知のボタン", code: 'vscode.window.showErrorMessage(message, "Show Log")', errors: untranslated },
    { name: "モーダルの詳細", code: 'vscode.window.showWarningMessage(message, { modal: true, detail: "No undo" })', errors: untranslated },
    { name: "文字を挟むテンプレート", code: "vscode.window.showInformationMessage(`Imported ${count}`)", errors: untranslated },
    { name: "項目の値", code: 'const row = { label: "Stopped", kind: "run" }', errors: untranslated },
    { name: "項目への代入", code: 'item.description = "Stopped"', errors: untranslated },
    { name: "条件で選ぶ文", code: 'const row = { title: failed ? "Failed" : vscode.l10n.t("Done") }', errors: untranslated },
    { name: "状態ごとに選ぶ文", code: 'const row = { label: { open: "Open", done: vscode.l10n.t("Done") }[state] }', errors: untranslated },
    { name: "つないだ文", code: 'const row = { description: count + " files" }', errors: untranslated },
    { name: "並べてつなぐ文", code: 'const row = { label: [...(agent ? ["Agent"] : []), state].join(" · ") }', errors: untranslated }
  ]
})
