import { execFileSync } from "node:child_process"
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { Schema } from "effect"
import { writeFiles } from "./vscode.ts"

const script = resolve(import.meta.dirname, "../skills/swarm-review/scripts/reviewdesk.mjs")

interface Begun {
  readonly workDirectory: string
  readonly beforeDirectory: string | undefined
  readonly diffFile: string | undefined
  readonly changesFile: string | undefined
  readonly findingsFiles: ReadonlyMap<string, string>
}

const BeginOutput = Schema.fromJsonString(
  Schema.Struct({
    workDirectory: Schema.String,
    beforeDirectory: Schema.optional(Schema.String),
    diffFile: Schema.optional(Schema.String),
    changesFile: Schema.optional(Schema.String),
    criteria: Schema.Array(Schema.Struct({ id: Schema.String, findings: Schema.String }))
  })
)

const begunOf = (output: string): Begun => {
  const begun = Schema.decodeSync(BeginOutput)(output)

  return {
    workDirectory: begun.workDirectory,
    beforeDirectory: begun.beforeDirectory,
    diffFile: begun.diffFile,
    changesFile: begun.changesFile,
    findingsFiles: new Map(begun.criteria.map((criterion) => [criterion.id, criterion.findings]))
  }
}

const writeAbsolute = async (files: Readonly<Record<string, string>>): Promise<void> => {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, content)
  }
}

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false
  )

const findingsFile = (begun: Begun, criterion: string): string => {
  const file = begun.findingsFiles.get(criterion)

  if (file === undefined) {
    throw new TypeError(`beginが観点${criterion}を返しませんでした`)
  }

  return file
}

const listFiles = async (folder: string): Promise<ReadonlyArray<string>> => {
  const entries = await readdir(folder, { withFileTypes: true })

  const nested = await Promise.all(
    entries.map((entry) => (entry.isDirectory() ? listFiles(join(folder, entry.name)) : Promise.resolve([join(folder, entry.name)])))
  )

  return nested.flat()
}

interface ChangesJson {
  readonly before: Readonly<Record<string, string>>
  readonly after: Readonly<Record<string, string>>
  readonly changes: ReadonlyArray<{ readonly status: string; readonly before?: string; readonly after?: string }>
}

interface ReviewInput {
  readonly files: Readonly<Record<string, string>>
  readonly begin: ReadonlyArray<string>
  readonly findings: Readonly<Record<string, ReadonlyArray<unknown>>>
  readonly diff?: {
    readonly before: Readonly<Record<string, string>>
    readonly changes: ChangesJson
    readonly patch: string
  }
}

export const reviewedWorkspace = async (input: ReviewInput): Promise<Readonly<Record<string, string>>> => {
  const root = await mkdtemp(join(tmpdir(), "e2e-run-"))

  try {
    await writeFiles(root, input.files)
    const run = (args: ReadonlyArray<string>): string => execFileSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" })
    const begun = begunOf(run(["begin", ...input.begin]))
    const { beforeDirectory, diffFile, changesFile } = begun
    await writeAbsolute({
      ...Object.fromEntries(
        Object.entries(input.findings).map(([criterion, findings]) => [
          findingsFile(begun, criterion),
          findings.map((finding) => `${JSON.stringify(finding)}\n`).join("")
        ])
      ),
      ...(input.diff === undefined || beforeDirectory === undefined || diffFile === undefined || changesFile === undefined
        ? {}
        : {
            ...Object.fromEntries(Object.entries(input.diff.before).map(([path, text]) => [join(beforeDirectory, path), text])),
            [diffFile]: input.diff.patch,
            [changesFile]: JSON.stringify(input.diff.changes)
          })
    })
    run(["finish", begun.workDirectory])

    if (await exists(begun.workDirectory)) {
      throw new TypeError(`finishが作業フォルダを消しませんでした: ${begun.workDirectory}`)
    }

    const paths = await listFiles(root)

    return Object.fromEntries(
      await Promise.all(paths.map(async (path) => [relative(root, path).replaceAll("\\", "/"), await readFile(path, "utf8")] as const))
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

export const singleFindingWorkspace = (message: string): ReturnType<typeof reviewedWorkspace> =>
  reviewedWorkspace({
    files: {
      "review-criteria/naming.md": "---\nshortDescription: 命名規則\nfullDescription: 変数名が役割を表すかを見る。\n---\n# 命名規則\n",
      "src/main.c": "int main() {\n  int tmp2 = 0;\n  return tmp2;\n}\n"
    },
    begin: ["--criteria", "review-criteria", "src"],
    findings: { naming: [{ file: "src/main.c", startLine: 2, startColumn: 7, endColumn: 11, message }] }
  })
