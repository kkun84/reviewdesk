import { defineRule, eslintCompatPlugin } from "@oxlint/plugins"
import { noLanguageModelApi } from "./no-language-model-api.ts"
import { noUntranslatedText } from "./no-untranslated-text.ts"

const noCurrentDate = defineRule({
  meta: {
    type: "problem",
    messages: {
      currentDate:
        "ここで現在の時刻を取らない。呼び出す側から時刻を引数で受ける。coreは、同じ引数にいつも同じ結果を返し、テストで時刻を固定できるようにする"
    }
  },
  createOnce: (context) => ({
    NewExpression: (node) => {
      const isNow = node.callee.type === "Identifier" && node.callee.name === "Date" && node.arguments.length === 0

      if (isNow) context.report({ node, messageId: "currentDate" })
    }
  })
})

export default eslintCompatPlugin({
  meta: { name: "reviewdesk" },
  rules: { "no-current-date": noCurrentDate, "no-language-model-api": noLanguageModelApi, "no-untranslated-text": noUntranslatedText }
})
