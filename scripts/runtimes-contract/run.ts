import { mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { Predicate } from "effect"
import { OTHER_CASE_ROOT, ROOT, type Files, type Links } from "./cases.ts"
import { runSteps, type Outcome, type Runtime, type Step } from "./drivers.ts"
import type { Reference } from "./results.ts"

interface Workspace {
  readonly files: Files
  readonly links?: Links
  readonly cwd?: string
  readonly calls: ReadonlyArray<ReadonlyArray<string>>
}

interface Observed {
  readonly outcomes: ReadonlyArray<Outcome>
  readonly files: ReadonlyArray<string>
  readonly folders: ReadonlyArray<string>
}

export interface Finished {
  readonly observed: Observed
  readonly writtenResults: ReadonlyArray<string>
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gu

const TIME = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/gu

const RUN_ID = /\d{8}-\d{6}-[0-9a-f]{4}(?=\.reviewdesk\.sarif)/gu

const NATIVE_DETAILS = [
  /(?<=JSONとして読めません\().*?(?=\)(?:\\n|"\n))/gu,
  /(?<=を読み書きできません: )(?!ワークスペース).*?(?="\n)/gu,
  /(?<=を読み込めません\().*?(?=\)(?:\\n|"\n))/gu,
  /(?<=をファイルとして読み込めません\([^)]*\): ).*?(?=\\n|"\n)/gu
]

const withOtherCaseDrive = (path: string): string =>
  path.replace(/^[A-Za-z](?=:)/u, (drive) => (drive === drive.toLowerCase() ? drive.toUpperCase() : drive.toLowerCase()))

const maskerFor = ({ files, calls }: Workspace, root: string): ((text: string) => string) => {
  const given = [...Object.values(files).filter((contents) => Predicate.isString(contents)), ...calls.flat()].join("\n")
  const known = new Set([...given.matchAll(UUID), ...given.matchAll(TIME)].map(([text]) => text))
  const unlessKnown = (mask: string) => (text: string) => (known.has(text) ? text : mask)

  return (text) =>
    NATIVE_DETAILS.reduce((masked, detail) => masked.replaceAll(detail, "<detail>"), text)
      .replaceAll(UUID, unlessKnown("<uuid>"))
      .replaceAll(TIME, unlessKnown("<time>"))
      .replaceAll(RUN_ID, "<run>")
      .replaceAll(root, ROOT)
      .replaceAll(withOtherCaseDrive(root), OTHER_CASE_ROOT)
}

const withRoot = (text: string, root: string): string => text.replaceAll(ROOT, root).replaceAll(OTHER_CASE_ROOT, withOtherCaseDrive(root))

const prepare = async ({ files, links = {}, cwd = "", calls }: Workspace, root: string): Promise<ReadonlyArray<Step>> => {
  await mkdir(root, { recursive: true })

  await Promise.all(
    Object.entries(files).map(async ([path, contents]) => {
      await mkdir(dirname(join(root, path)), { recursive: true })
      await writeFile(join(root, path), Predicate.isString(contents) ? withRoot(contents, root) : contents)
    })
  )
  await Promise.all(Object.entries(links).map(([path, target]) => symlink(join(root, target), join(root, path), "junction")))

  return calls.map((argv) => ({ cwd: join(root, cwd), argv: argv.map((arg) => withRoot(arg, root)) }))
}

const foldersIn = async (root: string): Promise<ReadonlyArray<string>> => {
  const entries = await readdir(root, { recursive: true, withFileTypes: true })

  return entries.filter((entry) => entry.isDirectory()).map((entry) => `${join(entry.parentPath, entry.name).replaceAll("\\", "/")}/`)
}

const readFiles = async (root: string): Promise<ReadonlyArray<readonly [path: string, contents: Buffer]>> => {
  const entries = await readdir(root, { recursive: true, withFileTypes: true })

  return Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const path = join(entry.parentPath, entry.name)

        return [path.replaceAll("\\", "/"), await readFile(path)] as const
      })
  )
}

type RunAll = (steps: ReadonlyArray<Step>) => Promise<ReadonlyArray<Outcome>>

export const nodeRunner =
  ({ main, version }: Reference): RunAll =>
  async (steps) => {
    const outcomes: Array<Outcome> = []

    for (const { cwd, argv } of steps) {
      const { exitCode, output } = await main(argv, cwd, version)
      outcomes.push({ exitCode, stdout: JSON.stringify(output, undefined, 2) })
    }

    return outcomes
  }

export const portRunner =
  (runtime: Runtime, scripts: string): RunAll =>
  (steps) =>
    runSteps(runtime, scripts, steps)

export const runWorkspaces = async (
  workspaces: ReadonlyArray<Workspace>,
  folder: string,
  runAll: RunAll
): Promise<ReadonlyArray<Finished>> => {
  const roots = workspaces.map((_, index) => join(folder, String(index)).replaceAll("\\", "/"))
  const steps = await Promise.all(workspaces.map((workspace, index) => prepare(workspace, roots[index] ?? "")))
  const outcomes = await runAll(steps.flat())
  let at = 0

  return Promise.all(
    workspaces.map(async (workspace, index) => {
      const root = roots[index] ?? ""
      const mask = maskerFor(workspace, root)
      const own = outcomes.slice(at, at + workspace.calls.length)
      at += workspace.calls.length
      const files = await readFiles(root)

      return {
        observed: {
          outcomes: own.map(({ exitCode, stdout }) => ({ exitCode, stdout: mask(`${stdout}\n`) })),
          files: files.map(([path, contents]) => mask(`${path}\n${contents.toString("utf8")}`)).toSorted(),
          folders: (await foldersIn(root)).map((path) => mask(path)).toSorted()
        },
        writtenResults: files
          .filter(
            ([path, contents]) =>
              path.endsWith(".sarif") && !contents.equals(Buffer.from(workspace.files[path.slice(root.length + 1)] ?? ""))
          )
          .map(([, contents]) => contents.toString("utf8"))
      }
    })
  )
}
