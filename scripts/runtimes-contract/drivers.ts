import { spawn } from "node:child_process"
import { once } from "node:events"
import { access, constants, readFile, writeFile } from "node:fs/promises"
import { delimiter, join } from "node:path"

export interface Step {
  readonly cwd: string
  readonly argv: ReadonlyArray<string>
}

export interface Outcome {
  readonly exitCode: number
  readonly stdout: string
}

export interface Runtime {
  readonly name: string
  readonly command: string
  readonly script: string
  readonly argsFor: (file: string, args: ReadonlyArray<string>) => ReadonlyArray<string>
  readonly driver: { readonly name: string; readonly contents: string }
}

const PYTHON_DRIVER = `
import base64, importlib.util, sys

script, jobs, results = sys.argv[1:]
spec = importlib.util.spec_from_file_location("reviewdesk", script)
reviewdesk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reviewdesk)
with open(jobs, encoding="ascii") as file:
    steps = [[base64.b64decode(field).decode("utf-8") for field in line.rstrip("\\n").split("\\t")] for line in file]
with open(results, "w", encoding="ascii") as file:
    for cwd, *argv in steps:
        exit_code, output = reviewdesk.main(argv, cwd)
        text = reviewdesk.json_text(output).encode("utf-8")
        file.write("{}\\t{}\\n".format(exit_code, base64.b64encode(text).decode("ascii")))
`

const POWERSHELL_DRIVER = `
param([string]$Script, [string]$Jobs, [string]$Results)
$utf8 = New-Object Text.UTF8Encoding $false
$lines = foreach ($line in [IO.File]::ReadAllLines($Jobs)) {
    $fields = [string[]]@(foreach ($field in $line.Split([char]9)) { $utf8.GetString([Convert]::FromBase64String($field)) })
    Set-Location -LiteralPath $fields[0]
    $values = [string[]]@($fields | Select-Object -Skip 1)
    $output = (& $Script @values) -join [string][char]10
    "$LASTEXITCODE$([char]9)$([Convert]::ToBase64String($utf8.GetBytes($output)))"
}
[IO.File]::WriteAllLines($Results, [string[]]@($lines))
`

const python = (command: string): Runtime => ({
  name: command,
  command,
  script: "reviewdesk.py",
  argsFor: (file, args) => [file, ...args],
  driver: { name: "driver.py", contents: PYTHON_DRIVER }
})

const powershell = (command: string): Runtime => ({
  name: command,
  command,
  script: "reviewdesk.ps1",
  argsFor: (file, args) => ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file, ...args],
  driver: { name: "driver.ps1", contents: POWERSHELL_DRIVER }
})

const isWindows = process.platform === "win32"

export const PATH = process.env["PATH"] ?? ""

export const environmentWith = (path: string): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== "PATH" && (name !== "TZ" || !isWindows))),
  PATH: path
})

export const isOnPath = async (command: string): Promise<boolean> => {
  const files = PATH.split(delimiter).map((folder) => join(folder, isWindows ? `${command}.exe` : command))

  const found = await Promise.all(
    files.map((file) =>
      access(file, constants.X_OK).then(
        () => true,
        () => false
      )
    )
  )

  return found.includes(true)
}

const REQUIRED = isWindows ? [python("python"), powershell("powershell")] : [python("python3")]

const OPTIONAL = [powershell("pwsh")]

export const availableRuntimes = async (): Promise<ReadonlyArray<Runtime>> => {
  const found = await Promise.all(OPTIONAL.map((runtime) => isOnPath(runtime.command)))

  return [...REQUIRED, ...OPTIONAL.filter((_, at) => found[at] === true)]
}

const encoded = (text: string): string => Buffer.from(text, "utf8").toString("base64")

const decoded = (line: string): Outcome => {
  const [exitCode, stdout = ""] = line.trim().split("\t")

  return { exitCode: Number(exitCode), stdout: Buffer.from(stdout, "base64").toString("utf8") }
}

export const runSteps = async (runtime: Runtime, folder: string, steps: ReadonlyArray<Step>): Promise<ReadonlyArray<Outcome>> => {
  const files = [runtime.driver.name, runtime.script, `${runtime.name}-jobs.txt`, `${runtime.name}-results.txt`]
  const [driver = "", script = "", jobs = "", results = ""] = files.map((file) => join(folder, file))
  await writeFile(driver, runtime.driver.contents)
  await writeFile(jobs, steps.map(({ cwd, argv }) => `${[cwd, ...argv].map((text) => encoded(text)).join("\t")}\n`).join(""))
  const child = spawn(runtime.command, [...runtime.argsFor(driver, [script, jobs, results])], { stdio: ["ignore", "ignore", "inherit"] })
  await once(child, "close")

  if (child.exitCode !== 0) throw new Error(`${runtime.name}のドライバーが終了コード${child.exitCode}で終わりました`)

  const text = await readFile(results, "utf8")

  return text
    .trim()
    .split("\n")
    .map((line) => decoded(line))
}
