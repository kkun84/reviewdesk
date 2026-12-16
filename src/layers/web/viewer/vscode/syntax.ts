type TokenKind =
  | "text"
  | "comment"
  | "string"
  | "number"
  | "keyword"
  | "control"
  | "type"
  | "function"
  | "variable"
  | "directive"
  | "constant"
  | "heading"
  | "key"
  | "tag"
  | "punctuation"

export interface Token {
  readonly text: string
  readonly kind: TokenKind
}

type Family = "c" | "script" | "python" | "shell" | "markdown" | "json" | "yaml" | "markup" | "plain"

interface Language {
  readonly id: string
  readonly family: Family
  readonly keywords: ReadonlySet<string>
  readonly control: ReadonlySet<string>
  readonly types: ReadonlySet<string>
  readonly constants: ReadonlySet<string>
}

const words = (text: string): ReadonlySet<string> => new Set(text.split(" ").filter((word) => word !== ""))

const C_CONTROL = words("if else for while do switch case default return break continue goto")

const SCRIPT_CONTROL = words(
  "if else for while do switch case default return break continue throw try catch finally import export from as await yield async of in"
)

const LANGUAGES = new Map<string, Omit<Language, "id">>(
  Object.entries({
    c: {
      family: "c",
      keywords: words("const static extern volatile struct union enum typedef sizeof inline register auto restrict signed unsigned"),
      control: C_CONTROL,
      types: words("void int char short long float double bool _Bool"),
      constants: words("NULL true false")
    },
    cpp: {
      family: "c",
      keywords: words(
        "const static extern volatile struct union enum typedef sizeof inline class public private protected virtual override template typename namespace using new delete this auto constexpr noexcept nullptr"
      ),
      control: words("if else for while do switch case default return break continue goto try catch throw"),
      types: words("void int char short long float double bool unsigned signed"),
      constants: words("NULL true false nullptr")
    },
    typescript: {
      family: "script",
      keywords: words(
        "const let var function class interface type enum extends implements new this super readonly public private protected static declare namespace module abstract typeof keyof infer satisfies instanceof void delete get set"
      ),
      control: SCRIPT_CONTROL,
      types: words("string number boolean any unknown never object symbol bigint undefined"),
      constants: words("true false null undefined NaN Infinity")
    },
    java: {
      family: "script",
      keywords: words(
        "class interface enum extends implements new this super public private protected static final abstract package void synchronized volatile transient native var record"
      ),
      control: words("if else for while do switch case default return break continue throw try catch finally import"),
      types: words("int long short byte char boolean float double String"),
      constants: words("true false null")
    },
    go: {
      family: "script",
      keywords: words("func var const type struct interface map chan package go defer select"),
      control: words("if else for switch case default return break continue goto fallthrough range import"),
      types: words("int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 float32 float64 string bool byte rune error any"),
      constants: words("true false nil iota")
    },
    rust: {
      family: "script",
      keywords: words(
        "fn let mut const static struct enum impl trait pub mod use crate self Self super where as ref move dyn unsafe extern type"
      ),
      control: words("if else for while loop match return break continue in await"),
      types: words("i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Result"),
      constants: words("true false None Some Ok Err")
    },
    python: {
      family: "python",
      keywords: words("def class lambda global nonlocal and or not is in None True False self async"),
      control: words(
        "if elif else for while return break continue pass try except finally raise import from as with yield await assert del"
      ),
      types: words("int str float bool list dict set tuple bytes object"),
      constants: words("None True False")
    }
  })
)

const EMPTY: Omit<Language, "id" | "family"> = { keywords: new Set(), control: new Set(), types: new Set(), constants: new Set() }

const EXTENSIONS = new Map<string, readonly [id: string, family?: Family]>(
  Object.entries({
    c: ["c"],
    h: ["c"],
    cpp: ["cpp"],
    cc: ["cpp"],
    cxx: ["cpp"],
    hpp: ["cpp"],
    ts: ["typescript"],
    mts: ["typescript"],
    cts: ["typescript"],
    tsx: ["typescriptreact", "script"],
    js: ["javascript", "script"],
    mjs: ["javascript", "script"],
    cjs: ["javascript", "script"],
    jsx: ["javascriptreact", "script"],
    java: ["java"],
    cs: ["csharp", "script"],
    go: ["go"],
    rs: ["rust"],
    py: ["python"],
    sh: ["shellscript", "shell"],
    bash: ["shellscript", "shell"],
    rb: ["ruby", "shell"],
    md: ["markdown", "markdown"],
    json: ["json", "json"],
    jsonc: ["jsonc", "json"],
    sarif: ["json", "json"],
    yml: ["yaml", "yaml"],
    yaml: ["yaml", "yaml"],
    toml: ["toml", "yaml"],
    html: ["html", "markup"],
    htm: ["html", "markup"],
    xml: ["xml", "markup"],
    css: ["css", "script"],
    sql: ["sql", "script"],
    php: ["php", "script"]
  })
)

const SCRIPT_BASE = new Map<string, string>(
  Object.entries({
    typescriptreact: "typescript",
    javascript: "typescript",
    javascriptreact: "typescript",
    csharp: "java",
    css: "typescript",
    sql: "typescript",
    php: "typescript"
  })
)

export const languageOf = (path: string): Language => {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase()
  const extension = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : ""
  const [id, family] = EXTENSIONS.get(extension) ?? ["plaintext", "plain"]
  const base = LANGUAGES.get(SCRIPT_BASE.get(id) ?? id)

  return base === undefined ? { id, family: family ?? "plain", ...EMPTY } : { id, ...base, family: family ?? base.family }
}

interface Rule {
  readonly pattern: RegExp
  readonly kind: (match: string, rest: string, language: Language) => TokenKind
}

const identifier = (match: string, rest: string, language: Language): TokenKind => {
  if (language.control.has(match)) return "control"

  if (language.keywords.has(match)) return "keyword"

  if (language.constants.has(match)) return "constant"

  if (language.types.has(match)) return language.family === "c" ? "keyword" : "type"

  if (/^\s*\(/u.test(rest)) return "function"

  if (match.endsWith("_t") || (language.family !== "python" && /^[A-Z][a-z0-9]+[A-Za-z0-9]*$/u.test(match))) return "type"

  return language.family === "python" || language.family === "shell" ? "text" : "variable"
}

const CODE_RULES: ReadonlyArray<Rule> = [
  { pattern: /^(["'`])(?:\\.|(?!\1).)*\1?/u, kind: () => "string" },
  { pattern: /^(?:0x[\da-f]+|\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?)[a-z]*/iu, kind: () => "number" },
  { pattern: /^[A-Za-z_$][\w$]*/u, kind: identifier },
  { pattern: /^\s+/u, kind: () => "text" },
  { pattern: /^[^\w\s"'`]+?/u, kind: () => "punctuation" }
]

interface State {
  readonly block: boolean
  readonly front: boolean
}

const push = (tokens: Array<Token>, text: string, kind: TokenKind): void => {
  const last = tokens.at(-1)

  if (last?.kind === kind) tokens[tokens.length - 1] = { text: last.text + text, kind }
  else if (text !== "") tokens.push({ text, kind })
}

const lineComment = (family: Family): string | undefined =>
  ({
    c: "//",
    script: "//",
    python: "#",
    shell: "#",
    yaml: "#",
    markdown: undefined,
    json: undefined,
    markup: undefined,
    plain: undefined
  })[family]

const blockComments = (family: Family): boolean => family === "c" || family === "script"

const commentStep = (
  rest: string,
  language: Language,
  block: boolean,
  comment: string | undefined
): readonly [string, TokenKind, boolean] | undefined => {
  if (block) {
    const end = rest.indexOf("*/")

    return end === -1 ? [rest, "comment", true] : [rest.slice(0, end + 2), "comment", false]
  }

  if (rest.startsWith("/*") && blockComments(language.family)) return ["/*", "comment", true]

  return comment !== undefined && rest.startsWith(comment) ? [rest, "comment", false] : undefined
}

const codeStep = (
  rest: string,
  language: Language,
  block: boolean,
  comment: string | undefined,
  directive: boolean
): readonly [string, TokenKind, boolean] => {
  const inComment = commentStep(rest, language, block, comment)

  if (inComment !== undefined) return inComment

  const header = directive ? /^<[\w./]+>/u.exec(rest)?.[0] : undefined

  if (header !== undefined) return [header, "string", false]

  const rule = CODE_RULES.find((candidate) => candidate.pattern.test(rest))
  const match = rule?.pattern.exec(rest)?.[0] ?? rest.slice(0, 1)

  return [match, rule?.kind(match, rest.slice(match.length), language) ?? "text", false]
}

const codeLine = (text: string, language: Language, state: State): readonly [ReadonlyArray<Token>, State] => {
  const tokens: Array<Token> = []
  let rest = text
  let block = state.block
  const comment = lineComment(language.family)

  if (language.family === "c" && /^\s*#\s*\w+/u.test(rest) && !block) {
    const directive = /^\s*#\s*\w+/u.exec(rest)?.[0] ?? ""
    push(tokens, directive, "directive")
    rest = rest.slice(directive.length)
  }

  const directive = tokens.length > 0

  while (rest !== "") {
    const [piece, kind, inBlock] = codeStep(rest, language, block, comment, directive)

    push(tokens, piece, kind)
    rest = rest.slice(piece.length)
    block = inBlock
  }

  return [tokens, { ...state, block }]
}

const yamlValueKind = (body: string): TokenKind => {
  if (/^-?\d/u.test(body)) return "number"

  return /^(true|false|null)$/u.test(body) ? "constant" : "string"
}

const yamlLine = (text: string): ReadonlyArray<Token> => {
  const tokens: Array<Token> = []
  const key = /^(\s*-?\s*)([\w.-]+)(\s*:)(.*)$/u.exec(text)

  if (text.trimStart().startsWith("#")) return [{ text, kind: "comment" }]

  if (key === null) return text === "" ? [] : [{ text, kind: /^\s*-?\s*["']/u.test(text) ? "string" : "text" }]

  push(tokens, key[1] ?? "", "punctuation")
  push(tokens, key[2] ?? "", "keyword")
  push(tokens, key[3] ?? "", "punctuation")

  const value = key[4] ?? ""
  const leading = /^\s*/u.exec(value)?.[0] ?? ""
  const body = value.slice(leading.length)
  push(tokens, leading, "text")
  push(tokens, body, yamlValueKind(body))

  return tokens
}

const markdownLine = (text: string): ReadonlyArray<Token> => {
  if (/^#{1,6}\s/u.test(text)) return [{ text, kind: "heading" }]

  const tokens: Array<Token> = []
  const marker = /^(\s*)([-*+]|\d+\.)(\s+)/u.exec(text)
  let rest = text

  if (marker !== null) {
    push(tokens, marker[1] ?? "", "text")
    push(tokens, marker[2] ?? "", "tag")
    push(tokens, marker[3] ?? "", "text")
    rest = text.slice(marker[0].length)
  }

  for (const part of rest.split(/(`[^`]*`)/u)) push(tokens, part, part.startsWith("`") ? "string" : "text")

  return tokens
}

const jsonLine = (text: string): ReadonlyArray<Token> => {
  const tokens: Array<Token> = []

  for (const part of text.split(/("(?:\\.|[^"\\])*"\s*:?|-?\d[\d.eE+-]*|\btrue\b|\bfalse\b|\bnull\b)/u)) {
    if (part.startsWith('"')) push(tokens, part, part.trimEnd().endsWith(":") ? "key" : "string")
    else if (/^-?\d/u.test(part)) push(tokens, part, "number")
    else if (/^(true|false|null)$/u.test(part)) push(tokens, part, "constant")
    else push(tokens, part, "punctuation")
  }

  return tokens
}

const markupLine = (text: string): ReadonlyArray<Token> => {
  const tokens: Array<Token> = []

  for (const part of text.split(/(<\/?[\w:-]+|\/?>|[\w:-]+=|"[^"]*")/u)) {
    if (/^<\/?[\w:-]+$/u.test(part) || /^\/?>$/u.test(part)) push(tokens, part, "tag")
    else if (part.endsWith("=") && /^[\w:-]+=$/u.test(part)) push(tokens, part, "variable")
    else if (part.startsWith('"')) push(tokens, part, "string")
    else push(tokens, part, "text")
  }

  return tokens
}

const FRONT_MATTER = "---"

const oneLine = (text: string, language: Language, state: State, first: boolean): readonly [ReadonlyArray<Token>, State] => {
  if (language.family === "markdown") {
    if (text === FRONT_MATTER && (first || state.front)) return [[{ text, kind: "punctuation" }], { ...state, front: first }]

    return [state.front ? yamlLine(text) : markdownLine(text), state]
  }

  if (language.family === "json") return [jsonLine(text), state]

  if (language.family === "yaml") return [yamlLine(text), state]

  if (language.family === "markup") return [markupLine(text), state]

  if (language.family === "plain") return [text === "" ? [] : [{ text, kind: "text" }], state]

  return codeLine(text, language, state)
}

export const tokenizeLines = (lines: ReadonlyArray<string>, language: Language): ReadonlyArray<ReadonlyArray<Token>> => {
  let state: State = { block: false, front: false }

  return lines.map((text, at) => {
    const [tokens, next] = oneLine(text, language, state, at === 0)
    state = next

    return tokens
  })
}
