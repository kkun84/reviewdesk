import { Schema } from "effect"
import { parse } from "yaml"

export const USER_FACING_FILES: ReadonlyArray<RegExp> = [
  /^package\.nls(?:\.[\w-]+)?\.json$/u,
  /^l10n\//u,
  /^skills\//u,
  /^scripts\/runtimes\//u,
  /^src\/entrypoints\/.*(?<!\.test\.ts)$/u,
  /^src\/layers\/vscode\/.*(?<!\.test\.ts)$/u,
  /^src\/layers\/web\/(?!.*\/testing\/).*(?<!\.test\.ts)$/u,
  /^src\/layers\/node\/cli\.ts$/u,
  /^src\/layers\/node\/cli-args\.ts$/u,
  /^src\/layers\/node\/cli-command\.ts$/u,
  /^src\/layers\/node\/cli-result\.ts$/u,
  /^src\/layers\/node\/result-commands\.ts$/u,
  /^src\/layers\/node\/run-commands\.ts$/u,
  /^src\/core\/review-run\.ts$/u
]

const Manifest = Schema.fromJsonString(Schema.Struct({ contributes: Schema.Unknown, engines: Schema.Struct({ vscode: Schema.String }) }))

const USER_FACING_PARTS: ReadonlyMap<string, (text: string) => string> = new Map([
  ["package.json", (text: string) => JSON.stringify(Schema.decodeSync(Manifest)(text))],
  ["action.yml", (text: string) => JSON.stringify(parse(text)).replaceAll(/("uses":"[^"@]+)@[^"]+/gu, "$1")]
])

interface ComparedValue {
  readonly name: string
  readonly valueIn: (text: string) => string | undefined
  readonly breaks: (from: string, to: string) => boolean
}

const COMPATIBILITY: ReadonlyMap<string, ComparedValue> = new Map([
  [
    "package.json",
    {
      name: "engines.vscode",
      valueIn: (text: string) => Schema.decodeSync(Manifest)(text).engines.vscode,
      breaks: (from: string, to: string) => from.localeCompare(to, "en", { numeric: true }) < 0
    }
  ],
  [
    "src/core/review-run.ts",
    {
      name: "FORMAT_VERSION",
      valueIn: (text: string) => /^export const FORMAT_VERSION = (\d+)$/mu.exec(text)?.[1],
      breaks: (from: string, to: string) => from !== to
    }
  ]
])

interface Versions {
  readonly before: () => string | undefined
  readonly after: () => string | undefined
}

export const changesUserFacing = (path: string, { before, after }: Versions): boolean => {
  const partOf = USER_FACING_PARTS.get(path)

  if (partOf === undefined) return USER_FACING_FILES.some((pattern) => pattern.test(path))
  const [from, to] = [before(), after()]

  return from === undefined || to === undefined || partOf(from) !== partOf(to)
}

export const incompatibleChange = (path: string, { before, after }: Versions): string | undefined => {
  const compared = COMPATIBILITY.get(path)

  if (compared === undefined) return undefined
  const [from, to] = [before(), after()].map((text) => (text === undefined ? undefined : compared.valueIn(text)))

  return from !== undefined && to !== undefined && compared.breaks(from, to) ? `${compared.name}(${from}から${to})` : undefined
}
