import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { afterAll, describe, expect, it } from "vitest"
import { CASES, type ExpectedStep } from "./runtimes-contract/cases.ts"
import { availableRuntimes } from "./runtimes-contract/drivers.ts"
import { linkCase, mutationsOf, preservationCase, REQUIRED_ITEMS, resultCases, type Reference } from "./runtimes-contract/results.ts"
import { nodeRunner, portRunner, runWorkspaces, shortNameCasesIn, type Finished } from "./runtimes-contract/run.ts"
import { bundleCode, portScripts, writeScripts } from "./skill-scripts.ts"

const folder = await mkdtemp(join(tmpdir(), "reviewdesk-runtimes-"))

const referenceFile = join(folder, "reference.mjs")

await writeFile(referenceFile, await bundleCode({ input: "scripts/runtimes-reference.ts", minify: false, platform: "node" }))

const reference = await import(pathToFileURL(referenceFile).href).then((module: Reference) => module)

const scripts = join(folder, "scripts")

await writeScripts(scripts, await portScripts())

const preservation = preservationCase(reference)
const linked = linkCase(reference)
const cases = [preservation.contract, ...CASES, ...resultCases(reference), linked, ...(await shortNameCasesIn(folder, linked))]
const mutations = mutationsOf(Object.values(reference.fullResults))

const workspaces = [
  ...cases.map(({ steps, ...workspace }) => ({ ...workspace, calls: steps.map(([, ...argv]) => argv) })),
  {
    files: Object.fromEntries(mutations.map(({ text }, index) => [`${index}.sarif`, text])),
    calls: mutations.map((_, index) => ["findings", "--result", `${index}.sarif`])
  }
]

const expected = await runWorkspaces(workspaces, join(folder, "node"), nodeRunner(reference))
const runtimes = await availableRuntimes()

const actual = new Map(
  await Promise.all(
    runtimes.map(
      async (runtime) => [runtime.name, await runWorkspaces(workspaces, join(folder, runtime.name), portRunner(runtime, scripts))] as const
    )
  )
)

const EMPTY: Finished = { observed: { outcomes: [], files: [], folders: [] }, writtenResults: [] }

const of = (finished: ReadonlyArray<Finished> | undefined, index: number): Finished => finished?.[index] ?? EMPTY

const names = cases.map(({ name }, index) => [name, index] as const)

const labeled = (finished: Finished) => finished.observed.outcomes.map((outcome, at) => [at, mutations[at]?.path, outcome])

const observedSteps = (steps: ReadonlyArray<ExpectedStep>, { observed }: Finished) =>
  steps.map(([, ...argv], at) => [observed.outcomes[at]?.exitCode, ...argv])

const declaredSteps = (finished: ReadonlyArray<Finished>) =>
  cases.map(({ name, steps }, index) => [name, steps, observedSteps(steps, of(finished, index))] as const)

const outcomesLackingRequired = ({ observed }: Finished) => observed.outcomes.filter((_, at) => mutations[at]?.lacksRequired === true)

afterAll(() => rm(folder, { recursive: true, force: true }))

describe.each(runtimes.map(({ name }) => name))("%sの実装", (name) => {
  it.each(names)("%sで、出力と終了コードと残すファイルとフォルダがNode.jsと同じ", (_name, index) => {
    expect(of(actual.get(name), index).observed).toStrictEqual(of(expected, index).observed)
  })

  it("値を1つずつ変えた結果ファイルを、Node.jsと同じく受け入れるか、同じ理由で拒む", () => {
    expect(labeled(of(actual.get(name), cases.length))).toStrictEqual(labeled(of(expected, cases.length)))
  })
})

describe.each([["node", expected] as const, ...actual])("%sの実装", (_name, finished) => {
  it.each(declaredSteps(finished))("%sで、決めた終了コードを返す", (_case, steps, exitCodes) => {
    expect(exitCodes).toStrictEqual(steps)
  })

  it("必須の項目が無いか、型が違う結果ファイルを、必ず拒む", () => {
    const outcomes = outcomesLackingRequired(of(finished, cases.length))

    expect(outcomes).toHaveLength(REQUIRED_ITEMS * 2)
    expect(outcomes.filter(({ exitCode }) => exitCode !== 1)).toStrictEqual([])
  })

  it("返信しても、返信のほかの項目と、知らない項目を変えない", () => {
    const [after = ""] = of(finished, 0).writtenResults

    expect(after).not.toBe("")
    expect(preservation.unmanaged(after)).toStrictEqual(preservation.before)
  })

  it("書き出した結果ファイルを、ビューアの読み手がすべて開ける", () => {
    const written = finished.flatMap(({ writtenResults }) => writtenResults)

    expect(written.length).toBeGreaterThan(0)
    expect(written.map((text) => reference.parseSarif(text)).filter(({ ok }) => !ok)).toStrictEqual([])
  })
})
