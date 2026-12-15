import { parse } from "yaml"

const ALLOWED_BUILDS: ReadonlySet<string> = new Set<string>()

const ALLOWED_RELEASE_AGE_EXCLUDES: ReadonlySet<string> = new Set<string>([
  "@mizchi/mutator@0.5.8",
  "@mizchi/mutator-bun@0.5.8",
  "@mizchi/mutator-core@0.5.8",
  "@mizchi/mutator-jest@0.5.8",
  "@mizchi/mutator-playwright@0.5.8",
  "@mizchi/mutator-typecheck@0.5.8",
  "@mizchi/mutator-vitest@0.5.8",
  "@mizchi/test-impact@0.5.8"
])

const MINIMUM_RELEASE_AGE = 10_080

const REQUIRED: ReadonlyArray<readonly [key: string, ok: (value: unknown) => boolean, expected: string]> = [
  ["minimumReleaseAge", (value) => typeof value === "number" && value >= MINIMUM_RELEASE_AGE, `>= ${MINIMUM_RELEASE_AGE}`],
  ["engineStrict", (value) => value === true, "true"],
  ["trustPolicy", (value) => value === "no-downgrade", "no-downgrade"],
  ["blockExoticSubdeps", (value) => value === true, "true"]
]

const FORBIDDEN_KEYS: ReadonlyArray<string> = [
  "trustPolicyExclude",
  "trustPolicyIgnoreAfter",
  "dangerouslyAllowAllBuilds",
  "onlyBuiltDependencies"
]

const POLICY_KEYS: ReadonlyArray<string> = [...REQUIRED.map(([key]) => key), ...FORBIDDEN_KEYS, "minimumReleaseAgeExclude", "allowBuilds"]

const kebab = (key: string): string => key.replaceAll(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)

const FORBIDDEN_OPTIONS: ReadonlyArray<string> = [
  ...POLICY_KEYS.flatMap((key) => [`--config.${key}`, `--config.${kebab(key)}`, `--${kebab(key)}`, `--no-${kebab(key)}`]),
  "--no-frozen-lockfile"
]

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u

const DEPENDENCY_FIELDS: ReadonlyArray<string> = ["dependencies", "devDependencies", "optionalDependencies"]

const unpinned = (file: string, field: string, versions: unknown): ReadonlyArray<string> =>
  isRecord(versions)
    ? Object.entries(versions)
        .filter(([, version]) => typeof version !== "string" || !EXACT_VERSION.test(version))
        .map(([name, version]) => `${file}: ${field} ${name} must be an exact version, not ${JSON.stringify(version)}`)
    : []

export const checkWorkspace = (source: string): ReadonlyArray<string> => {
  const parsed: unknown = parse(source)
  const config = isRecord(parsed) ? parsed : {}

  const required = REQUIRED.flatMap(([key, ok, expected]) => (ok(config[key]) ? [] : [`pnpm-workspace.yaml: ${key} must be ${expected}`]))
  const forbidden = FORBIDDEN_KEYS.flatMap((key) => (key in config ? [`pnpm-workspace.yaml: ${key} is not allowed`] : []))
  const builds = isRecord(config["allowBuilds"]) ? Object.entries(config["allowBuilds"]) : []

  const unexpectedBuilds = builds
    .filter(([name, allowed]) => allowed !== false && !ALLOWED_BUILDS.has(name))
    .map(([name]) => `pnpm-workspace.yaml: allowBuilds must not enable ${name}`)

  const excludes: ReadonlyArray<unknown> =
    config["minimumReleaseAgeExclude"] === undefined ? [] : [config["minimumReleaseAgeExclude"]].flat()

  const unexpectedExcludes = excludes.flatMap((entry) =>
    typeof entry === "string" && ALLOWED_RELEASE_AGE_EXCLUDES.has(entry)
      ? []
      : [`pnpm-workspace.yaml: minimumReleaseAgeExclude must not exclude ${JSON.stringify(entry)}`]
  )

  return [
    ...required,
    ...forbidden,
    ...unexpectedBuilds,
    ...unexpectedExcludes,
    ...unpinned("pnpm-workspace.yaml", "overrides", config["overrides"])
  ]
}

export const checkPackageJson = (source: string): ReadonlyArray<string> => {
  const parsed: unknown = JSON.parse(source)

  if (!isRecord(parsed)) {
    return []
  }

  const settings = "pnpm" in parsed ? ['package.json: move the "pnpm" settings to pnpm-workspace.yaml'] : []

  return [...settings, ...DEPENDENCY_FIELDS.flatMap((field) => unpinned("package.json", field, parsed[field]))]
}

export const checkNpmrc = (source: string): ReadonlyArray<string> =>
  source
    .split("\n")
    .map((line) => line.split("=")[0]?.trim() ?? "")
    .filter((key) => POLICY_KEYS.some((policy) => key === policy || key === kebab(policy)))
    .map((key) => `.npmrc: ${key} must be set only in pnpm-workspace.yaml`)

export const checkCommands = (file: string, source: string): ReadonlyArray<string> =>
  source
    .split("\n")
    .flatMap((line, index) =>
      FORBIDDEN_OPTIONS.flatMap((option) =>
        new RegExp(`${option.replaceAll(".", "\\.")}(?![\\w-])`, "u").test(line)
          ? [`${file}:${index + 1}: ${option} overrides the pnpm supply-chain policy`]
          : []
      )
    )
