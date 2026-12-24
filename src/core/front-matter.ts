import { Result } from "effect"
import { parseJson, string } from "./json-reader.ts"
import type { CriterionDocument, Rule } from "./review-run.ts"
import { splitLines } from "./text.ts"
import { isHttpUri } from "./uri.ts"

const FRONT_MATTER = /^---\r?\n(?:([\s\S]*?)\r?\n)??---[ \t]*(?:\r?\n|$)/u

const HEADING = /^ {0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/u

const FENCE = /^ {0,3}(`{3,}(?!.*`)|~{3,})[ \t]*(.*)/u

const FIELD_LINE = /^([A-Za-z][A-Za-z0-9_-]*)[ \t]*:[ \t]*(.*?)[ \t]*$/u

const BLOCK_SCALAR = /^([|>])[0-9+-]*$/u

const INDENTED_OR_BLANK = /^(?:[ \t].*)?$/u

const HIGH_SURROGATE_END = /[\uD800-\uDBFF]$/u

const TITLE_FIELDS = ["shortDescription", "title", "name"]

const DESCRIPTION_FIELDS = ["fullDescription", "description"]

const TEXT_LIMIT = 1024

interface SplitMarkdown {
  readonly frontMatter: string
  readonly body: string
}

const splitFrontMatter = (markdown: string): SplitMarkdown => {
  const found = FRONT_MATTER.exec(markdown)

  return found === null ? { frontMatter: "", body: markdown } : { frontMatter: found[1] ?? "", body: markdown.slice(found[0].length) }
}

const unquoteScalar = (raw: string): string => {
  if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
    return Result.getOrElse(
      Result.flatMap(parseJson(raw, "scalar"), (value) => string(value, "scalar")),
      () => raw.slice(1, -1)
    )
  }

  return raw.length >= 2 && raw.startsWith("'") && raw.endsWith("'") ? raw.slice(1, -1).replaceAll("''", "'") : raw
}

const blockScalar = (style: string, following: ReadonlyArray<string>): string => {
  const end = following.findIndex((line) => !INDENTED_OR_BLANK.test(line))
  const lines = (end === -1 ? following : following.slice(0, end)).map((line) => line.trim())

  return lines.join(style === ">" ? " " : "\n")
}

const readFields = (frontMatter: string): ReadonlyMap<string, string> => {
  const fields = new Map<string, string>()
  const lines = splitLines(frontMatter)

  for (const [at, line] of lines.entries()) {
    const [, key = "", raw = ""] = FIELD_LINE.exec(line) ?? []
    const style = BLOCK_SCALAR.exec(raw)?.[1]
    const value = (style === undefined ? unquoteScalar(raw) : blockScalar(style, lines.slice(at + 1))).trim()

    if (key !== "" && value !== "" && !fields.has(key)) fields.set(key, value)
  }

  return fields
}

const clip = (text: string): string => text.slice(0, TEXT_LIMIT).replace(HIGH_SURROGATE_END, "")

const firstField = (fields: ReadonlyMap<string, string>, names: ReadonlyArray<string>): string | undefined => {
  const name = names.find((candidate) => fields.has(candidate))

  return name === undefined ? undefined : clip(fields.get(name) ?? "")
}

const firstHeading = (body: string): string | undefined => {
  let opened: string | undefined

  for (const line of splitLines(body)) {
    const [, fence, rest] = FENCE.exec(line) ?? []
    const heading = HEADING.exec(line)?.[1]

    if (opened === undefined && heading !== undefined) return clip(heading)

    if (opened === undefined) {
      opened = fence
    } else if (fence?.startsWith(opened) === true && rest === "") {
      opened = undefined
    }
  }

  return undefined
}

const fileTitle = (file: string): string => {
  const [name = file, parent = ""] = file.split("/").toReversed()

  if (name.toLowerCase() === "skill.md" && parent !== "") return clip(parent)

  const dot = name.lastIndexOf(".")

  return clip(dot > 0 ? name.slice(0, dot) : name)
}

interface ExtractedCriterion {
  readonly rule: Rule
  readonly document: CriterionDocument
}

export const extractCriterion = (file: string, markdown: string, title?: string): ExtractedCriterion => {
  const { frontMatter, body } = splitFrontMatter(markdown)
  const fields = readFields(frontMatter)
  const fullDescription = firstField(fields, DESCRIPTION_FIELDS)
  const helpUri = fields.get("helpUri")

  return {
    rule: {
      id: file,
      shortDescription: title ?? firstField(fields, TITLE_FIELDS) ?? firstHeading(body) ?? fileTitle(file),
      ...(fullDescription === undefined ? {} : { fullDescription }),
      ...(helpUri === undefined || !isHttpUri(helpUri) ? {} : { helpUri })
    },
    document: { ruleId: file, body: markdown }
  }
}
