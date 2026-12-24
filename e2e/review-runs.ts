import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { writeFiles } from "./vscode.ts"

const script = resolve(import.meta.dirname, "../skills/reviewdesk-record/scripts/reviewdesk.mjs")

const writeAbsolute = async (files: Readonly<Record<string, string>>): Promise<void> => {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, content)
  }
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
  readonly targets?: ReadonlyArray<string>
  readonly findings: Readonly<Record<string, ReadonlyArray<unknown>>>
  readonly unruledFindings?: ReadonlyArray<unknown>
  readonly unfinishedCriteria?: ReadonlyArray<string>
  readonly diff?: {
    readonly before?: Readonly<Record<string, string>>
    readonly changes: ChangesJson
    readonly patch: string
  }
}

export const reviewedWorkspace = async (input: ReviewInput): Promise<Readonly<Record<string, string>>> => {
  const root = await mkdtemp(join(tmpdir(), "e2e-run-"))
  const temp = await mkdtemp(join(tmpdir(), "e2e-work-"))

  try {
    await writeFiles(root, input.files)
    const run = (args: ReadonlyArray<string>): string => execFileSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" })
    const findingsArgs: Array<string> = []
    const tempFiles: Record<string, string> = {}

    const findingsFiles =
      input.unruledFindings === undefined
        ? Object.entries(input.findings).map(([file, findings]) => ({ criterion: { file }, findings }))
        : [{ findings: input.unruledFindings }]

    for (const [index, content] of findingsFiles.entries()) {
      const path = join(temp, `part-${index}.json`)
      tempFiles[path] = JSON.stringify(content)
      findingsArgs.push("--findings", path)
    }

    const subjectArgs: Array<string> = []

    if (input.diff === undefined) {
      for (const target of input.targets ?? []) {
        subjectArgs.push("--target", target)
      }
    } else {
      const diffFile = join(temp, "diff.patch")
      const changesFile = join(temp, "changes.json")
      tempFiles[diffFile] = input.diff.patch
      tempFiles[changesFile] = JSON.stringify(input.diff.changes)
      subjectArgs.push("--diff", diffFile, "--changes", changesFile)

      if (input.diff.before !== undefined) {
        const beforeDir = join(temp, "before")

        for (const [path, text] of Object.entries(input.diff.before)) {
          tempFiles[join(beforeDir, path)] = text
        }

        subjectArgs.push("--before-dir", beforeDir)
      }
    }

    for (const unfinished of input.unfinishedCriteria ?? []) {
      findingsArgs.push("--unfinished-criterion", unfinished)
    }

    await writeAbsolute(tempFiles)
    run(["save", ...subjectArgs, ...findingsArgs])

    const paths = await listFiles(root)

    return Object.fromEntries(
      await Promise.all(paths.map(async (path) => [relative(root, path).replaceAll("\\", "/"), await readFile(path, "utf8")] as const))
    )
  } finally {
    await rm(temp, { recursive: true, force: true })
    await rm(root, { recursive: true, force: true })
  }
}

export const singleFindingWorkspace = (message: string): ReturnType<typeof reviewedWorkspace> =>
  reviewedWorkspace({
    files: {
      "review-criteria/naming.md": "---\nshortDescription: 命名規則\nfullDescription: 変数名が役割を表すかを見る。\n---\n# 命名規則\n",
      "src/main.c": "int main() {\n  int tmp2 = 0;\n  return tmp2;\n}\n"
    },
    targets: ["src"],
    findings: { "review-criteria/naming.md": [{ file: "src/main.c", startLine: 2, startColumn: 7, endColumn: 11, message }] }
  })
