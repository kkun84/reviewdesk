import { defineConfig, type DummyRuleMap, type OxlintOverride } from "oxlint"

type Strict = "error" | ["error", object]

interface ExplainedRules {
  readonly reason: string
  readonly rules: DummyRuleMap
}

interface ExplainedOverride {
  readonly reason: string
  readonly override: OxlintOverride
}

const NETWORK_GLOBALS = ["fetch", "XMLHttpRequest", "WebSocket", "EventSource"].map((name) => ({
  name,
  message: "外と通信しない。通信が要るなら、許す理由をこの設定に書く"
}))

const LOCAL_TIME = "人に見せる日時は、src/core/local-time.tsのlocalTimeLabelで、閲覧しているPCのローカル時刻にする"

const INTL = { name: "Intl", message: `${LOCAL_TIME}。Intlの書式は、月と日の並びが地域で変わる` }

const roundabout = (name: string) => ({
  name,
  message: `グローバルは${name}を通さず名前で使う。通すと、fetchなどを禁じる検査を抜けてしまう。テストで差し替える時はvi.stubGlobalを使う。テストのワーカーはファイルの間で使い回すので、直に書き換えると他のテストに残る`
})

const SRC_GLOBALS = [...NETWORK_GLOBALS, INTL, roundabout("global")]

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

const ENV = {
  object: "process",
  property: "env",
  message: "設定はVS Codeの設定か引数から読む。環境変数は、利用者に見えない所で動きを変える"
}

const TEST_ENV = {
  object: "process",
  property: "env",
  message: "環境変数を直に書き換えず、vi.stubEnvを使う。テストのワーカーはファイルの間で使い回すので、直に書き換えると他のテストに残る"
}

const LOCALE_FORMATS = ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"].map((property) => ({
  property,
  message: `${LOCAL_TIME}。地域ごとの書式は、月と日の並びが変わる`
}))

const LAYER_PROPERTIES = [
  { property: "toISOString", message: `${LOCAL_TIME}。toISOStringはUTCになる` },
  {
    property: "rename",
    message:
      "結果ファイルはvscode.workspace.fs.writeFileでその場に書く。上書きのrenameは移す先を先に消すので、開いているタブが閉じ、エクスプローラーの行が一度消える"
  },
  {
    property: "tooltip",
    message: "情報をツールチップに入れない。マウスを使わない人やタッチの画面では見られない。行のlabelかdescriptionか、レビューの概要に出す"
  }
]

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
    "result",
    "sandbox"
  ],
  SWALLOWING_MESSAGE
)

const MATCHING = effectFunctions(
  ["match", "matchCause", "matchCauseEager", "matchCauseEffect", "matchCauseEffectEager", "matchEager", "matchEffect"],
  SWALLOWING_MESSAGE
)

const RUNNING = effectFunctions(
  [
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
  ],
  "Effectは入口の1か所で実行する。拡張機能ではextension.tsのManagedRuntimeを、層の中ではrunnerOfが返すrunかstartを使う。書き出しスクリプトではcli-result.tsのrunCommandを使う"
)

const VALUES_IN_SRC = [ENV, ...LOCALE_FORMATS]

const VALUES_IN_LAYERS = [...VALUES_IN_SRC, JSON_PARSE, ...LAYER_PROPERTIES]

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
    "書き出しスクリプトは、effectと、ここに挙げたNode.jsの組み込みモジュールだけで動かす。GitやSVNはエージェントが動かし、スクリプトは書かれた差分と変更の一覧を読んで確かめるだけにする。ここで差分を作ると、1つのバージョン管理システムに縛られる"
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

const STRICT_RULES = {
  "max-lines-per-function": ["error", { max: 80, skipBlankLines: true }],
  "no-console": "error",
  "unicorn/no-abusive-eslint-disable": "error",
  "typescript/no-floating-promises": "error",
  "typescript/no-misused-promises": "error",
  "typescript/await-thenable": "error",
  "typescript/no-unnecessary-type-assertion": "error",
  "typescript/no-unnecessary-condition": "error",
  "vitest/no-standalone-expect": ["error", { additionalTestBlockFunctions: ["it.effect", "it.effect.each"] }],
  "typescript/no-explicit-any": "error",
  "no-empty": "error",
  "typescript/no-empty-function": "error",
  complexity: ["error", { max: 15 }],
  "unicorn/filename-case": ["error", { case: "kebabCase" }],
  "import/no-default-export": "error",
  "oxc/no-accumulating-spread": "error",
  "anti-slop/no-array-filter-map": "error",
  "anti-slop/no-reduce-accumulator-copy": "error",
  "anti-slop/no-chained-type-assertions": "error",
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
  "anti-slop-effect/no-manual-effect-error-tag": "error",
  "anti-slop-effect/no-manual-tag-comparison": "error",
  "anti-slop-effect/no-manual-tagged-construction": "error",
  "anti-slop-effect/no-service-constructor-imports": "error",
  "anti-slop-effect/prefer-effect-match": "error"
} satisfies Readonly<Record<string, Strict>>

const EXPLAINED_RULES: ReadonlyArray<ExplainedRules> = [
  {
    reason: "Schemaの値とその型を、同じ名前で並べて宣言する。本当の二重の宣言は型検査が止める",
    rules: { "no-redeclare": "off" }
  },
  {
    reason: "型付きのエラーとサービスを、種類ごとに1つのファイルにまとめる(errors.ts、ports.ts)",
    rules: { "max-classes-per-file": "off" }
  },
  {
    reason: "1つの形式を読む関数や、場面を並べたテストは、行数で分けると追いにくい。関数の長さはmax-lines-per-functionで抑える",
    rules: { "max-lines": "off" }
  },
  {
    reason: "ASCIIだけを照合する正規表現では、uの有無で結果が変わらない",
    rules: { "require-unicode-regexp": "off" }
  },
  {
    reason: '_tagは、Effectのタグ付きの型を判別する名前。notice["_tag"]のような角括弧の書き方で、名前の規則を避けさせない',
    rules: { "no-underscore-dangle": ["error", { allow: ["_tag"] }], "dot-notation": "error" }
  },
  {
    reason: "VS CodeとEffectの型は読み取り専用でないので、満たすには回り道の型や関数が要る",
    rules: { "typescript/prefer-readonly-parameter-types": "off" }
  },
  {
    reason: "確認はページの中に出す。confirm()は、ページの埋め込み方によっては開かず、いつも「いいえ」になる",
    rules: { "no-alert": "error" }
  },
  {
    reason: "exactOptionalPropertyTypesでは省略できる項目にundefinedを入れられず、値が無い時にキーごと省くにはこの形が要る",
    rules: { "anti-slop/no-conditional-empty-object-spread": "off" }
  },
  {
    reason: "理由のコメントを求める規則で、コメントを書かない決まり(scripts/lint/no-comments)と両立しない。srcではasそのものを禁じている",
    rules: { "anti-slop/require-safety-comment-for-type-assertion": "off" }
  }
]

const VALUE_OVERRIDES: ReadonlyArray<ExplainedOverride> = [
  {
    reason:
      "型の無いJSONとYAMLをunknownで受け、確かめて型の付いた値に変える関数だけを置くファイル。coreはSchemaを使わず手で読む。誤りを「JSONのパス: 日本語の理由」で返し、PythonとPowerShellの実装と同じ文にするためである",
    override: {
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
        "anti-slop/no-unsafe-dictionary-type": "off"
      }
    }
  },
  {
    reason: "effectを読まずに、YAMLの設定の値の型をtypeofで確かめる",
    override: { files: ["scripts/lint/pnpm-policy/rule.ts"], rules: { "anti-slop/no-runtime-typeof": "off" } }
  },
  {
    reason: "拡張機能は、ファイルをFileStoreから非同期に読み、外と通信しない。手近な書き方で迂回させない",
    override: {
      files: ["src/**"],
      rules: {
        "typescript/consistent-type-assertions": ["error", { assertionStyle: "never" }],
        "node/no-sync": "error",
        "no-restricted-globals": ["error", ...SRC_GLOBALS, ...["globalThis", "window", "self"].map((name) => roundabout(name))]
      }
    }
  },
  {
    reason: "coreは、同じ引数にいつも同じ結果を返す。型だけの読み込みも、下の読み込みの制限を抜ける書き方をさせない",
    override: {
      files: ["src/core/**"],
      rules: {
        "reviewdesk/no-current-date": "error",
        "typescript/consistent-type-imports": ["error", { disallowTypeAnnotations: true }]
      }
    }
  },
  {
    reason: "HTMLのビューアの表示と更新も、時刻をMessageで受け取る。時刻を取るのはviewer-commands.tsだけにする",
    override: {
      files: ["src/layers/web/**"],
      excludeFiles: ["src/layers/web/viewer/viewer-commands.ts"],
      rules: { "reviewdesk/no-current-date": "error" }
    }
  },
  {
    reason:
      "拡張機能を、特定のモデルやエージェント製品に依存させない。no-restricted-propertiesは変数の名前しか見ないので、vscodeから読んだ物を追う規則で止める",
    override: { files: ["src/layers/**", "src/entrypoints/**"], rules: { "reviewdesk/no-language-model-api": "error" } }
  },
  {
    reason:
      "画面に出す文を、VS Codeの表示言語に合わせて訳す。見つけるのは直に書いた文だけで、変数で渡した文や、coreとservicesが返した文は見つからない。拡張機能が利用者に見せる文は、coreとservicesではタグ付きの値で返し、layers/vscodeが訳す。結果ファイルを読めない理由と書き出しスクリプトの誤りは、エージェントが読んで直すための文なので、日本語のままcoreとservicesに持つ",
    override: {
      files: ["src/layers/vscode/**", "src/entrypoints/extension/**"],
      excludeFiles: ["**/*.test.ts"],
      rules: { "reviewdesk/no-untranslated-text": "error" }
    }
  }
]

const MODULES_BY_LAYER: ReadonlyArray<ExplainedOverride> = [
  {
    reason:
      "禁じるモジュールを並べると、新しく足したパッケージや組み込みモジュールが素通りするので、層ごとに読んでよい物だけを挙げる。effect/Effectのような下のモジュールも、Effectの関数の制限を抜けるので止める",
    override: {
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
    }
  },
  {
    reason: "servicesは、拡張機能と書き出しスクリプトの両方で動かす",
    override: {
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
    }
  },
  {
    reason: "vscode.workspace.fsは、リモートのワークスペースのファイルにも届き、ファイルをごみ箱へ移せる",
    override: {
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
    }
  },
  {
    reason: "node:*とまとめて許すと、import()で通信のモジュールを読める。architecture.rules.jsonの通信の規則は、import()を見ない",
    override: {
      files: ["src/layers/node/**", "src/entrypoints/cli/**"],
      rules: { "no-restricted-imports": ["error", { patterns: [onlyNodeModules(NODE_MODULES)] }] }
    }
  },
  {
    reason: "Node.jsにflockのAPIが無いので、別々のプロセスの返信を1つずつ書く排他だけは、flockコマンドを動かす",
    override: {
      files: ["src/layers/node/result-lock.ts"],
      rules: { "no-restricted-imports": ["error", { patterns: [onlyNodeModules([...NODE_MODULES, "node:child_process"])] }] }
    }
  },
  {
    reason: "手元のファイルやOSに左右されない、メモリの中だけのテスト用の層",
    override: {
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
    }
  },
  {
    reason: "ブラウザで動くかを、ビルドする前に確かめる",
    override: {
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
    }
  }
]

const PROPERTIES_BY_LAYER: ReadonlyArray<ExplainedOverride> = [
  {
    reason:
      "外から入る値の読み方、時刻、乱数、失敗の返し方を、決めた1つの方法に揃える。overridesは同じ規則の設定を足し合わせず、後のもので置き換えるので、この一覧の項目は、どれも要る禁止を全て並べる。effectの版を上げてエラーを受ける関数が増えたら、SWALLOWINGとMATCHINGに足す",
    override: {
      files: ["src/core/**", "src/services/**"],
      rules: {
        "no-restricted-properties": [
          "error",
          ...VALUES_IN_SRC,
          JSON_PARSE,
          ...NONDETERMINISM,
          ...CATCH_CAUSE,
          ...SWALLOWING,
          ...MATCHING,
          ...RUNNING
        ]
      }
    }
  },
  {
    reason: "JSON.parseを使う唯一の場所",
    override: {
      files: ["src/core/json-reader.ts"],
      rules: {
        "no-restricted-properties": ["error", ...VALUES_IN_SRC, ...NONDETERMINISM, ...CATCH_CAUSE, ...SWALLOWING, ...MATCHING, ...RUNNING]
      }
    }
  },
  {
    reason: "時刻と乱数は、layersの実装が取る",
    override: {
      files: ["src/layers/**", "src/entrypoints/**"],
      rules: { "no-restricted-properties": ["error", ...VALUES_IN_LAYERS, ...CATCH_CAUSE, ...SWALLOWING, ...MATCHING, ...RUNNING] }
    }
  },
  {
    reason: "失敗を通知に変える唯一の場所なので、catchCauseを許す",
    override: {
      files: ["src/entrypoints/extension/commands.ts"],
      rules: { "no-restricted-properties": ["error", ...VALUES_IN_LAYERS, ...SWALLOWING, ...MATCHING, ...RUNNING] }
    }
  },
  {
    reason: "書き出しスクリプトのEffectを動かす唯一の場所",
    override: {
      files: ["src/layers/node/cli-result.ts"],
      rules: { "no-restricted-properties": ["error", ...VALUES_IN_LAYERS, ...CATCH_CAUSE, ...SWALLOWING, ...MATCHING] }
    }
  },
  {
    reason: "effect/uiのCommandは失敗しない処理しか受け取らないので、成功と失敗のどちらもMessageに変えるmatchを許す",
    override: {
      files: ["src/layers/web/**"],
      rules: {
        "no-restricted-properties": ["error", ...VALUES_IN_LAYERS, ...NONDETERMINISM, ...CATCH_CAUSE, ...SWALLOWING, ...RUNNING]
      }
    }
  },
  {
    reason: "HTMLのビューアのEffectを動かす唯一の場所",
    override: {
      files: ["src/entrypoints/web/**"],
      rules: { "no-restricted-properties": ["error", ...VALUES_IN_LAYERS, ...CATCH_CAUSE, ...SWALLOWING, ...MATCHING] }
    }
  },
  {
    reason:
      "effect/uiの表示と更新は、同じModelとMessageから同じ結果を返す関数なので、ブラウザとのやりとりをviewer-commands.tsと入口だけに置く",
    override: {
      files: ["src/layers/web/**"],
      excludeFiles: ["src/layers/web/viewer/viewer-commands.ts", ...TEST_FILES],
      rules: { "no-restricted-globals": ["error", ...SRC_GLOBALS, ...BROWSER_GLOBALS] }
    }
  }
]

const TEST_OVERRIDES: ReadonlyArray<ExplainedOverride> = [
  {
    reason: "テストは、壊れた値をasで作り、作った値をJSON.parseで読み戻し、Effect.exitで失敗を確かめる",
    override: {
      files: TEST_FILES,
      rules: {
        "typescript/consistent-type-assertions": "off",
        "no-restricted-imports": ["error", { paths: [ORACLE_PROPERTY] }],
        "no-restricted-properties": ["error", ...NONDETERMINISM, TEST_ENV]
      }
    }
  },
  {
    reason: "実際のファイルで確かめるテストを、src/layers/nodeだけに置く",
    override: {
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
    }
  },
  {
    reason: "手元とCIで動かすツールは、結果を標準出力に書き、順に実行する",
    override: { files: ["scripts/**", "e2e/**"], rules: { "no-await-in-loop": "off", "no-console": "off" } }
  },
  {
    reason: "scriptsのテストも、srcのテストと同じワーカーで動く",
    override: {
      files: ["scripts/**/*.test.ts"],
      rules: {
        "no-restricted-globals": ["error", roundabout("globalThis"), roundabout("global")],
        "no-restricted-properties": ["error", TEST_ENV]
      }
    }
  },
  {
    reason: "飛ばしたE2Eは、落ちないまま、確かめていない振る舞いを増やす。onlyは、playwright.config.tsのforbidOnlyがCIで止める",
    override: {
      files: ["e2e/**"],
      rules: {
        "no-restricted-properties": [
          "error",
          { property: "skip", message: "E2Eを飛ばさない。落ちるなら直し、要らないなら消す" },
          { property: "fixme", message: "E2Eを飛ばさない。落ちるなら直し、要らないなら消す" },
          { property: "fail", message: "落ちるE2Eを成功として数えない。直すか、要らないなら消す" }
        ]
      }
    }
  },
  {
    reason: "Vitest、Playwright、oxlintは、設定とプラグインを既定のexportで読む",
    override: {
      files: ["oxlint.config.ts", "vitest.config.ts", "playwright.config.ts", "e2e/global-setup.ts", "scripts/lint/oxlint-plugin/index.ts"],
      rules: { "import/no-default-export": "off" }
    }
  },
  {
    reason: "Playwrightは1つ目の引数の分割代入から依存するfixtureを読むので、依存が無いfixtureは({}, use) => …としか書けない",
    override: { files: ["e2e/fixtures.ts"], rules: { "no-empty-pattern": ["error", { allowObjectPatternsAsParameters: true }] } }
  }
]

const IGNORED = {
  "生成物と、ツールの出力": ["dist", "out", "coverage", ".mutator", ".oracle-gaps", "test-results", ".vscode-test", ".ref"],
  わざと問題を入れたレビュー用のサンプル: ["examples"],
  "上流との差分を比べられるよう、書き換えない写し": ["tools/oxlint/anti-slop"]
}

export default defineConfig({
  plugins: ["typescript", "unicorn", "oxc", "import", "promise", "node", "vitest"],
  jsPlugins: [
    { name: "anti-slop", specifier: "./tools/oxlint/anti-slop/index.ts" },
    { name: "anti-slop-effect", specifier: "./tools/oxlint/anti-slop/effect/index.ts" },
    { name: "reviewdesk", specifier: "./scripts/lint/oxlint-plugin/index.ts" }
  ],
  categories: { correctness: "error", suspicious: "error", perf: "error", pedantic: "error" },
  options: { typeAware: true },
  rules: Object.fromEntries([STRICT_RULES, ...EXPLAINED_RULES.map(({ rules }) => rules)].flatMap((rules) => Object.entries(rules))),
  ignorePatterns: Object.values(IGNORED).flat(),
  overrides: [...VALUE_OVERRIDES, ...MODULES_BY_LAYER, ...PROPERTIES_BY_LAYER, ...TEST_OVERRIDES].map(({ override }) => override)
})
