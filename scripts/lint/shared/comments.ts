import { extname } from "node:path"
import { parseSync } from "oxc-parser"

interface Comment {
  readonly start: number
  readonly end: number
}

const SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"])

const HASH = /\\.#?|"(?:\\.|[^"\\\n])*"|'[^'\n]*'|(?<comment>(?<=^|[ \t])#.*)/gmu

const PYTHON = /"""(?:\\[\s\S]|[^\\])*?"""|'''(?:\\[\s\S]|[^\\])*?'''|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|(?<comment>#.*)/gu

const POWERSHELL =
  /`.|@"[ \t]*\r?\n[\s\S]*?\n"@|@'[ \t]*\r?\n[\s\S]*?\n'@|"(?:`[\s\S]|\$\((?:"(?:`[\s\S]|[^"`])*"|'[^']*'|\([^()"']*\)|[^"'()])*\)|[^"`])*"|'[^']*'|(?<comment><#[\s\S]*?(?:#>|$(?![\s\S]))|(?<=^|[\s;(){}|,&])#.*)/gmu

const STRINGS_OR_COMMENT: ReadonlyMap<string, RegExp> = new Map([
  [".css", /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|(?<comment>\/\*[\s\S]*?(?:\*\/|$))/gu],
  [".html", /(?<comment><!--[\s\S]*?(?:-->|$))/gu],
  [".jsonc", /"(?:\\.|[^"\\\n])*"|(?<comment>\/\/.*|\/\*[\s\S]*?(?:\*\/|$))/gu],
  [".ps1", POWERSHELL],
  [".py", PYTHON],
  [".sh", HASH],
  [".yaml", HASH],
  [".yml", HASH]
])

const extensionOf = (path: string): string => extname(path).toLowerCase()

export const isScriptFile = (path: string): boolean => SCRIPT_EXTENSIONS.has(extensionOf(path))

export const hasCommentSyntax = (path: string): boolean => isScriptFile(path) || STRINGS_OR_COMMENT.has(extensionOf(path))

export const commentsOf = (path: string, source: string): ReadonlyArray<Comment> => {
  if (isScriptFile(path)) return parseSync(path, source).comments

  const pattern = STRINGS_OR_COMMENT.get(extensionOf(path))

  return pattern === undefined
    ? []
    : [...source.matchAll(pattern)].flatMap(({ index, groups }) => {
        const comment = groups?.["comment"]

        return comment === undefined ? [] : [{ start: index, end: index + comment.length }]
      })
}
