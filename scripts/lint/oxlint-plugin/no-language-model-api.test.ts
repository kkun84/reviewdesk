import { RuleTester } from "oxlint/plugins-dev"
import { describe, it } from "vitest"
import { noLanguageModelApi } from "./no-language-model-api.ts"

Object.assign(RuleTester, { describe, it })

const modelApi = [{ messageId: "modelApi" }]

new RuleTester().run("no-language-model-api", noLanguageModelApi, {
  valid: [
    { name: "ほかのAPI", code: 'import * as vscode from "vscode"\nvscode.window.showInformationMessage(message)' },
    { name: "ほかの名前付きの読み込み", code: 'import { window } from "vscode"' },
    { name: "ほかのAPIの分割代入", code: 'import * as vscode from "vscode"\nconst { window } = vscode' },
    { name: "vscodeの下の下にある同じ名前", code: 'import * as vscode from "vscode"\nvscode.window.chat' },
    { name: "同じ名前の変数で選ぶ項目", code: 'import * as vscode from "vscode"\nvscode[chat]' },
    { name: "ほかのモジュールの同じ名前", code: 'import { chat } from "./chat.ts"\nimport * as room from "./room.ts"\nroom.chat' },
    { name: "同じ名前の別の変数", code: 'import * as vscode from "vscode"\nconst open = (vscode) => vscode.chat' }
  ],
  invalid: [
    { name: "Language Model API", code: 'import * as vscode from "vscode"\nvscode.lm.selectChatModels()', errors: modelApi },
    {
      name: "チャット",
      code: 'import * as vscode from "vscode"\nvscode.chat.createChatParticipant("reviewdesk", handler)',
      errors: modelApi
    },
    { name: "別の名前で読んだ名前空間", code: 'import * as code from "vscode"\nconst open = () => code.lm', errors: modelApi },
    { name: "既定の読み込み", code: 'import code from "vscode"\ncode.lm', errors: modelApi },
    { name: "角かっこで選ぶ項目", code: 'import * as vscode from "vscode"\nvscode["lm"]', errors: modelApi },
    { name: "名前付きの読み込み", code: 'import { chat, lm, window } from "vscode"', errors: [...modelApi, ...modelApi] },
    { name: "別の名前を付けた読み込み", code: 'import { lm as models } from "vscode"', errors: modelApi },
    { name: "分割代入", code: 'import * as vscode from "vscode"\nconst { lm: models, window } = vscode', errors: modelApi }
  ]
})
