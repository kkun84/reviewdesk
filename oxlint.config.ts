import { defineConfig } from "oxlint"

const NETWORK = "この拡張機能は外と通信しない。通信を足す時は、設計を見直し、許す理由をプルリクエストの説明に書く"

const NETWORK_GLOBALS = ["fetch", "XMLHttpRequest", "WebSocket", "EventSource"].map((name) => ({ name, message: NETWORK }))

const DIALOG_GLOBALS = ["alert", "confirm", "prompt"].map((name) => ({
  name,
  message:
    "確認はページの中に出す。ブラウザのダイアログは、ページの埋め込み方によっては開かない。confirm()はいつも「いいえ」になり、先へ進めなくなる"
}))

const SRC_GLOBALS = [...NETWORK_GLOBALS, ...DIALOG_GLOBALS]

const BROWSER_GLOBALS = [
  "document",
  "window",
  "navigator",
  "location",
  "localStorage",
  "sessionStorage",
  "crypto",
  "globalThis",
  "self"
].map((name) => ({
  name,
  message: "ブラウザとのやりとりは、表示の外で行う。画面の部品と更新はMessageとCommandを返し、Commandの中身はviewer-commands.tsに書く"
}))

const JSON_PARSE = {
  object: "JSON",
  property: "parse",
  message:
    "外から入るJSONは、使う前に解析して型の付いた値にする。coreとservicesでは、json-reader.tsのparseJsonと読み取り関数で読む。layersとentrypointsでは、EffectのSchema.fromJsonStringでdecodeする"
}

const NONDETERMINISM = [
  {
    object: "Date",
    property: "now",
    message: "時刻はEffectのClockから取る。テストではTestClockで固定する"
  },
  {
    object: "Math",
    property: "random",
    message:
      "乱数はテストで固定できる所から取る。coreとservicesではports.tsのEntropyから、HTMLのビューアではviewer-commands.tsのコマンドから受け取る"
  }
]

const effectFunctions = (properties: ReadonlyArray<string>, message: string) =>
  properties.map((property) => ({ object: "Effect", property, message }))

const SWALLOWING_MESSAGE =
  "型付きのエラーを握りつぶさない。エラーはそのまま返し、別のエラーや値に移す時はcatchTagで種類を名指しする。利用者への通知に変えるのはsrc/entrypoints/extension/commands.tsだけ"

const CATCH_CAUSE = effectFunctions(["catchCause"], SWALLOWING_MESSAGE)

const SWALLOWING = effectFunctions(
  [
    "catch",
    "catchCauseFilter",
    "catchCauseIf",
    "catchDefect",
    "catchEager",
    "catchFilter",
    "catchIf",
    "eventually",
    "exit",
    "firstSuccessOf",
    "flip",
    "ignore",
    "ignoreCause",
    "option",
    "orDie",
    "orElseSucceed",
    "repeatOrElse",
    "result",
    "retryOrElse",
    "sandbox"
  ],
  SWALLOWING_MESSAGE
)

const MATCHING = effectFunctions(
  ["match", "matchCause", "matchCauseEager", "matchCauseEffect", "matchCauseEffectEager", "matchEager", "matchEffect"],
  SWALLOWING_MESSAGE
)

const RUNNERS = [
  "runCallback",
  "runCallbackWith",
  "runFork",
  "runForkWith",
  "runPromise",
  "runPromiseExit",
  "runPromiseExitWith",
  "runPromiseWith",
  "runSync",
  "runSyncExit",
  "runSyncExitWith",
  "runSyncWith"
]

const RUNNING_MESSAGE =
  "Effectは入口の1か所で実行する。直に実行すると、想定外の失敗がログに残らない。拡張機能ではextension.tsのManagedRuntimeを、層の中ではrunnerOfが返すrunかstartを使う。書き出しスクリプトではcli-result.tsのrunCommandを使う"

const EFFECT_RUNNING = effectFunctions(RUNNERS, RUNNING_MESSAGE)

const RUNNING = RUNNERS.map((property) => ({ property, message: RUNNING_MESSAGE }))

interface RestrictedProperty {
  readonly object?: string
  readonly property: string
  readonly message: string
}

const LOCALE_FORMATS = ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"].map((property) => ({
  property,
  message: "人に見せる日時は、src/core/local-time.tsで書式を決める。地域の書式は、月と日の並びが変わる"
}))

const restrictedInSrc = (...properties: ReadonlyArray<RestrictedProperty>): ["error", ...Array<RestrictedProperty>] => [
  "error",
  ...LOCALE_FORMATS,
  ...properties
]

const LAYER_ERROR_PROPERTIES = [JSON_PARSE, ...SWALLOWING, ...MATCHING]

const LAYER_PROPERTIES = [...LAYER_ERROR_PROPERTIES, ...CATCH_CAUSE, ...RUNNING]

const RUNTIME_PROPERTIES = [...LAYER_ERROR_PROPERTIES, ...EFFECT_RUNNING]

const VSCODE_PROPERTIES = [
  {
    property: "rename",
    message:
      "結果ファイルは、FileStoreのreplaceで、vscode.workspace.fs.writeFileを使ってその場で書き換える。renameの上書きは、VS Codeが移す先のファイルを先に消すので、開いているエディタのタブが閉じ、エクスプローラーの行が一度消える"
  },
  {
    property: "tooltip",
    message:
      "ツールチップを付けず、行のlabelかdescription、レビューの概要に出す。マウスを置いた時にしか見えない情報は、マウスを使わない人やタッチの画面では見られない"
  }
]

const CORE_VALUES = "coreは純粋な関数だけにする。ファイルや時刻などの外とのやりとりと、Effectで組む手順はservicesに置く"

const except = (modules: ReadonlyArray<string>) => modules.map((name) => `!${name}`)

const onlyModules = (modules: ReadonlyArray<string>, message: string) => ({
  group: [
    "**",
    ...except(modules.filter((name) => !name.includes("/"))),
    "*/**",
    ...except(modules.filter((name) => name.includes("/"))),
    "!./**",
    "!../**"
  ],
  message
})

const ORACLE_PROPERTY = {
  name: "@tanstack/oracles",
  importNames: ["oracleProperty"],
  message:
    "src/layers/test/oracles.tsのoraclePropertyを使う。法則がわざと間違えた答えを拒むことを確かめるcalibrationsを、型で必須にしている"
}

const NODE_MODULES = ["effect", "node:crypto", "node:events", "node:fs", "node:fs/promises", "node:path", "node:timers/promises"]

const onlyNodeModules = (modules: ReadonlyArray<string>) =>
  onlyModules(
    modules,
    "書き出しスクリプトは、effectと、ここに挙げたNode.jsの組み込みモジュールだけで動かす。他のプログラムを動かすのは、flockで排他を取るresult-lock.tsだけにする。差分は、エージェントがGitやSVNで作って渡す"
  )

const TEST_MODULES = [
  "effect",
  "effect/testing",
  "effect/ui",
  "effect/ui/html",
  "effect/ui/html/testing",
  "effect/ui/testing",
  "@effect/vitest",
  "@tanstack/oracles",
  "fast-check",
  "sarif",
  "vitest"
]

const TEST_FILES = ["src/**/*.test.ts", "src/**/testing/**"]

export default defineConfig({
  plugins: ["typescript", "unicorn", "oxc", "import", "promise", "node", "vitest"],
  jsPlugins: [
    {
      name: "anti-slop",
      specifier: "./tools/oxlint/anti-slop/index.ts"
    },
    {
      name: "anti-slop-effect",
      specifier: "./tools/oxlint/anti-slop/effect/index.ts"
    }
  ],
  categories: {
    correctness: "error",
    suspicious: "error",
    perf: "error",
    pedantic: "error"
  },
  options: {
    typeAware: true
  },
  rules: {
    "no-redeclare": "off",
    "max-classes-per-file": "off",
    "max-lines": "off",
    "max-lines-per-function": [
      "error",
      {
        max: 80,
        skipBlankLines: true
      }
    ],
    "require-unicode-regexp": "off",
    "no-underscore-dangle": [
      "error",
      {
        allow: ["_meta", "_tag"]
      }
    ],
    "dot-notation": "error",
    "typescript/prefer-readonly-parameter-types": "off",
    "no-console": "error",
    "unicorn/no-abusive-eslint-disable": "error",
    "typescript/no-floating-promises": "error",
    "typescript/no-misused-promises": "error",
    "typescript/await-thenable": "error",
    "typescript/no-unnecessary-type-assertion": "error",
    "typescript/no-unnecessary-condition": "error",
    "vitest/no-standalone-expect": [
      "error",
      {
        additionalTestBlockFunctions: ["it.effect", "it.effect.each"]
      }
    ],
    "typescript/no-explicit-any": "error",
    "no-empty": "error",
    "typescript/no-empty-function": "error",
    complexity: [
      "error",
      {
        max: 15
      }
    ],
    "unicorn/filename-case": [
      "error",
      {
        case: "kebabCase"
      }
    ],
    "import/no-default-export": "error",
    "oxc/no-accumulating-spread": "error",
    "anti-slop/no-array-filter-map": "error",
    "anti-slop/no-reduce-accumulator-copy": "error",
    "anti-slop/no-chained-type-assertions": "error",
    "anti-slop/no-conditional-empty-object-spread": "off",
    "anti-slop/no-known-value-widening": "error",
    "anti-slop/no-module-mocking": "error",
    "anti-slop/no-object-parameters": "error",
    "anti-slop/no-reflect-apply": "error",
    "anti-slop/no-reflect-get": "error",
    "anti-slop/no-runtime-typeof": "error",
    "anti-slop/no-shape-in-symbol-names": "error",
    "anti-slop/no-unknown-parameters": "error",
    "anti-slop/no-unknown-returns": "error",
    "anti-slop/no-unknown-type-aliases": "error",
    "anti-slop/no-unsafe-dictionary-type": "error",
    "anti-slop/no-widen-then-assert": "error",
    "anti-slop/require-readable-spacing": "error",
    "anti-slop/require-safety-comment-for-type-assertion": "off",
    "anti-slop-effect/no-manual-effect-error-tag": "error",
    "anti-slop-effect/no-manual-tag-comparison": "error",
    "anti-slop-effect/no-manual-tagged-construction": "error",
    "anti-slop-effect/no-service-constructor-imports": "error",
    "anti-slop-effect/prefer-effect-match": "error"
  },
  ignorePatterns: [
    "dist",
    "out",
    ".ref",
    "examples",
    "tools/oxlint/anti-slop",
    "coverage",
    ".mutator",
    ".oracle-gaps",
    "test-results",
    ".vscode-test"
  ],
  overrides: [
    {
      files: [
        "src/core/json-reader.ts",
        "src/core/parse-run.ts",
        "src/core/parse-run.test.ts",
        "src/core/findings.ts",
        "src/core/diff-spec.ts",
        "src/core/diff-spec.test.ts",
        "scripts/lint/pnpm-policy/rule.ts"
      ],
      rules: {
        "anti-slop/no-unknown-parameters": "off",
        "anti-slop/no-unknown-returns": "off",
        "anti-slop/no-runtime-typeof": "off",
        "anti-slop/no-unsafe-dictionary-type": "off"
      }
    },
    {
      files: ["src/**"],
      rules: {
        "typescript/consistent-type-assertions": ["error", { assertionStyle: "never" }],
        "typescript/no-non-null-assertion": "error",
        "node/no-process-env": "error",
        "node/no-sync": "error",
        "no-restricted-globals": ["error", { globals: SRC_GLOBALS, checkGlobalObject: true }]
      }
    },
    {
      files: ["src/core/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              {
                name: "effect",
                allowImportNames: ["Array", "Order", "Option", "Predicate", "Result"],
                message: `${CORE_VALUES}。coreでeffectから使えるのは、値を扱うArray、Order、Option、Predicate、Resultだけ`
              }
            ],
            patterns: [onlyModules(["effect"], `${CORE_VALUES}。coreが読む外のモジュールはeffectだけ`)]
          }
        ]
      }
    },
    {
      files: ["src/services/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              onlyModules(
                ["effect"],
                "servicesは手順だけを書き、VS CodeもNode.jsも知らない。外とのやりとりはports.tsのサービスを通し、中身はlayersに置く"
              )
            ]
          }
        ]
      }
    },
    {
      files: ["src/layers/vscode/**", "src/entrypoints/extension/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              onlyModules(
                ["effect", "vscode", "node:crypto", "node:os"],
                "拡張機能のファイルの読み書きはvscode.workspace.fsを通す。リモートのワークスペースでも動くように、Node.jsのモジュールはここに挙げたものだけを使う"
              )
            ]
          }
        ]
      }
    },
    {
      files: ["src/layers/node/**", "src/entrypoints/cli/**"],
      rules: { "no-restricted-imports": ["error", { patterns: [onlyNodeModules(NODE_MODULES)] }] }
    },
    {
      files: ["src/layers/node/result-lock.ts"],
      rules: { "no-restricted-imports": ["error", { patterns: [onlyNodeModules([...NODE_MODULES, "node:child_process"])] }] }
    },
    {
      files: ["src/layers/test/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              onlyModules(
                ["effect", "fast-check", "@tanstack/oracles"],
                "テスト用の層はメモリの中だけで動かす。実際のファイルやVS Codeを読まない"
              )
            ]
          }
        ]
      }
    },
    {
      files: ["src/layers/web/**", "src/entrypoints/web/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              onlyModules(
                ["effect", "effect/ui", "effect/ui/html"],
                "HTMLのビューアはブラウザで動く。VS CodeとNode.jsのモジュールを読まない"
              )
            ]
          }
        ]
      }
    },
    {
      files: ["src/core/**", "src/services/**"],
      rules: {
        "no-restricted-properties": restrictedInSrc(JSON_PARSE, ...NONDETERMINISM, ...CATCH_CAUSE, ...SWALLOWING, ...MATCHING, ...RUNNING)
      }
    },
    {
      files: ["src/core/json-reader.ts"],
      rules: { "no-restricted-properties": restrictedInSrc(...NONDETERMINISM, ...CATCH_CAUSE, ...SWALLOWING, ...MATCHING, ...RUNNING) }
    },
    {
      files: ["src/layers/**", "src/entrypoints/**"],
      rules: { "no-restricted-properties": restrictedInSrc(...LAYER_PROPERTIES) }
    },
    {
      files: ["src/layers/vscode/**"],
      rules: { "no-restricted-properties": restrictedInSrc(...LAYER_PROPERTIES, ...VSCODE_PROPERTIES) }
    },
    {
      files: ["src/layers/vscode/index.ts"],
      rules: { "no-restricted-properties": restrictedInSrc(...RUNTIME_PROPERTIES, ...CATCH_CAUSE, ...VSCODE_PROPERTIES) }
    },
    {
      files: ["src/entrypoints/extension/extension.ts"],
      rules: { "no-restricted-properties": restrictedInSrc(...RUNTIME_PROPERTIES, ...CATCH_CAUSE) }
    },
    {
      files: ["src/entrypoints/extension/commands.ts"],
      rules: { "no-restricted-properties": restrictedInSrc(...RUNTIME_PROPERTIES) }
    },
    {
      files: ["src/layers/node/cli-result.ts"],
      rules: { "no-restricted-properties": restrictedInSrc(...LAYER_ERROR_PROPERTIES, ...CATCH_CAUSE) }
    },
    {
      files: ["src/layers/web/**"],
      rules: { "no-restricted-properties": restrictedInSrc(JSON_PARSE, ...NONDETERMINISM, ...CATCH_CAUSE, ...SWALLOWING, ...RUNNING) }
    },
    {
      files: ["src/entrypoints/web/**"],
      rules: { "no-restricted-properties": restrictedInSrc(...LAYER_ERROR_PROPERTIES, ...CATCH_CAUSE) }
    },
    {
      files: ["src/layers/web/**"],
      excludeFiles: ["src/layers/web/viewer/viewer-commands.ts", ...TEST_FILES],
      rules: { "no-restricted-globals": ["error", ...SRC_GLOBALS, ...BROWSER_GLOBALS] }
    },
    {
      files: TEST_FILES,
      rules: {
        "typescript/consistent-type-assertions": "off",
        "no-restricted-imports": ["error", { paths: [ORACLE_PROPERTY] }],
        "no-restricted-properties": ["error", ...NONDETERMINISM]
      }
    },
    {
      files: TEST_FILES,
      excludeFiles: ["src/layers/node/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [ORACLE_PROPERTY],
            patterns: [
              onlyModules(
                TEST_MODULES,
                "src/layers/nodeの外のテストは、VS CodeとNode.jsに頼らず、src/layers/testのインメモリの層で確かめる。実際のファイルで確かめるテストは、src/layers/nodeに置く"
              )
            ]
          }
        ]
      }
    },
    {
      files: ["scripts/**", "e2e/**"],
      rules: { "no-await-in-loop": "off", "no-console": "off" }
    },
    {
      files: ["oxlint.config.ts", "vitest.config.ts", "playwright.config.ts", "e2e/global-setup.ts"],
      rules: { "import/no-default-export": "off" }
    },
    {
      files: ["e2e/fixtures.ts"],
      rules: { "no-empty-pattern": ["error", { allowObjectPatternsAsParameters: true }] }
    }
  ]
})
