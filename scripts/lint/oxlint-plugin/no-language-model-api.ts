import { defineRule, type ESTree } from "@oxlint/plugins"

const MODEL_APIS: ReadonlySet<string> = new Set(["chat", "lm"])

const isModelApi = (key: ESTree.Node, computed = false): boolean => {
  if (key.type === "Identifier") return !computed && MODEL_APIS.has(key.name)

  return key.type === "Literal" && MODEL_APIS.has(String(key.value))
}

const readFrom = (namespace: ESTree.Node): ReadonlyArray<ESTree.Node> => {
  const { parent } = namespace

  if (parent?.type === "MemberExpression" && parent.object === namespace) {
    return isModelApi(parent.property, parent.computed) ? [parent] : []
  }

  if (parent?.type !== "VariableDeclarator" || parent.id.type !== "ObjectPattern") return []

  return parent.id.properties.filter((property) => property.type === "Property" && isModelApi(property.key, property.computed))
}

export const noLanguageModelApi = defineRule({
  meta: {
    type: "problem",
    messages: {
      modelApi:
        "拡張機能は、特定のモデルやエージェント製品に依存しないよう、Language Model APIとチャットを使わない。レビューはスキルがエージェントに行わせる"
    }
  },
  createOnce: (context) => ({
    ImportDeclaration: (node) => {
      if (node.source.value !== "vscode") return

      const reads = node.specifiers.flatMap((specifier) =>
        specifier.type === "ImportSpecifier"
          ? [specifier].filter(({ imported }) => isModelApi(imported))
          : context.sourceCode
              .getDeclaredVariables(specifier)
              .flatMap(({ references }) => references.flatMap(({ identifier }) => readFrom(identifier)))
      )

      for (const read of reads) context.report({ node: read, messageId: "modelApi" })
    }
  })
})
