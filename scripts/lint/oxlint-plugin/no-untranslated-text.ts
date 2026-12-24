import { defineRule, type ESTree } from "@oxlint/plugins"
import { isString } from "effect/Predicate"

const SHOWN_KEYS: ReadonlySet<string> = new Set(["description", "label", "message", "title", "tooltip"])

const SHOWING_FUNCTION = /^(?:confirm|fact|notify|show(?:Error|Information|Warning)Message)$/u

const CONTAINERS: ReadonlySet<string> = new Set([
  "ArrayExpression",
  "LogicalExpression",
  "ObjectExpression",
  "SpreadElement",
  "TemplateLiteral"
])

const LETTER = /\p{L}/u

const nameOf = (node: ESTree.Node): string => {
  if (node.type === "Identifier") return node.name

  return node.type === "MemberExpression" && !node.computed ? node.property.name : ""
}

const isL10nArgument = (value: ESTree.Node): boolean => value.parent?.type === "CallExpression" && nameOf(value.parent.callee) === "t"

const isShowingCall = (node: ESTree.Node | null): boolean => node?.type === "CallExpression" && SHOWING_FUNCTION.test(nameOf(node.callee))

const showsValueOf = (key: string, owner: ESTree.Node): boolean => SHOWN_KEYS.has(key) || (key === "detail" && isShowingCall(owner.parent))

const showsText = (node: ESTree.Node, parent: ESTree.Node): boolean => {
  if (parent.type === "CallExpression") return node.type !== "ObjectExpression" && isShowingCall(parent)

  if (parent.type === "AssignmentExpression") return SHOWN_KEYS.has(nameOf(parent.left))

  return (
    parent.type === "Property" && parent.value === node && showsValueOf(nameOf(parent.key), parent.parent) && !isL10nArgument(parent.parent)
  )
}

const passesOn = (node: ESTree.Node, parent: ESTree.Node): boolean => {
  if (parent.type === "CallExpression") return parent.callee === node

  if (parent.type === "MemberExpression") return parent.object === node

  if (parent.type === "Property") return parent.value === node

  if (parent.type === "ConditionalExpression") return parent.test !== node

  return parent.type === "BinaryExpression" ? parent.operator === "+" : CONTAINERS.has(parent.type)
}

const isShown = (node: ESTree.Node): boolean =>
  node.parent !== null && (showsText(node, node.parent) || (passesOn(node, node.parent) && isShown(node.parent)))

export const noUntranslatedText = defineRule({
  meta: {
    type: "problem",
    messages: {
      untranslated:
        "画面に出す文を直に書かない。vscode.l10n.t()で包み、l10n/bundle.l10n.ja.jsonに訳を足す。直に書いた文は、VS Codeの表示言語を変えても訳されない"
    }
  },
  createOnce: (context) => ({
    Literal: (node) => {
      if (isString(node.value) && LETTER.test(node.value) && isShown(node)) context.report({ node, messageId: "untranslated" })
    },
    TemplateLiteral: (node) => {
      if (node.quasis.some(({ value }) => LETTER.test(value.cooked ?? "")) && isShown(node)) {
        context.report({ node, messageId: "untranslated" })
      }
    }
  })
})
