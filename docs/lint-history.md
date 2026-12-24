# lintの設定と、その理由

このリポジトリのlintの設定のうち、既定から変えたものと、その理由を記録します。カスタムlintの理由は、各ルールのREADME.mdにあります。

- [ja-space](../scripts/lint/ja-space/README.md)
- [no-suppress](../scripts/lint/no-suppress/README.md)
- [no-comments](../scripts/lint/no-comments/README.md)
- [pnpm-policy](../scripts/lint/pnpm-policy/README.md)
- [errors-as-values](../scripts/lint/errors-as-values/README.md)
- [require-catch-binding](../scripts/lint/require-catch-binding/README.md)

設定を変える時は、ここに理由を書き足します。lintに掛かる書き方を別の書き方で避けるのではなく、設定を変えるべきかをここで判断します。

## oxlint([oxlint.config.ts](../oxlint.config.ts))

### JSONではなくTypeScriptで書く

oxlintの`overrides`は、同じ規則の設定を足し合わせず、後のもので置き換えます。JSONの`.oxlintrc.json`では、禁止する関数の一覧を4か所に写していたので、1か所にだけ足し忘れると、その層だけ規則が緩みます。TypeScriptの設定なら、一覧に名前を付けて使い回せ、設定の形も型で確かめられます。

### `typescript/prefer-readonly-parameter-types`: off

VS CodeやEffectの型は読み取り専用ではないため、この規則を満たすには、`vscode.ExtensionContext`の代わりの独自型や、層を作る関数を余計に作る必要があります。回り道のコードを生むだけなので、規則を外しました。

### `no-underscore-dangle`: `_tag`と`_meta`を許す

Effectのタグ付きの型は`_tag`で判別するので、この名前は避けられません。許さないと、`notice["_tag"]`のように角括弧で書いて規則を避けるコードが生まれます。

### `dot-notation`: error

上の角括弧の書き方を、規則で塞ぎました。名前が規則に掛かるなら、角括弧で避けるのではなく、設定で許すかどうかを決めます。

### `no-restricted-properties`: `src/core`、`src/services`、`src/layers/web`で`Date.now`と`Math.random`を禁止

時刻と乱数をテストで固定できるように、時刻はEffectの`Clock`から取ります。乱数は、`src/core`と`src/services`では`ports.ts`の`Entropy`から取り、HTMLのビューアでは`viewer-commands.ts`のコマンドが作ってMessageで渡します。引数の無い`new Date()`は、oxlintでは止まりません。

### `no-restricted-properties`: `src`で、型付きのエラーを握りつぶすEffectの関数を禁止

`Effect.catch`、`catchCause`、`catchIf`、`catchFilter`、`catchDefect`、`ignore`、`orElseSucceed`、`orDie`、`option`、`result`、`exit`、`flip`、`match`などを禁止します。サービスの関数はエラーをそのまま返し、利用者への通知に変えるのは`src/entrypoints/extension/commands.ts`だけにするためです。別のエラーや値に移す時は、`catchTag`で種類を名指しします。テストでは`Effect.exit`や`Effect.flip`で失敗を確かめるので、テストファイルには掛けません。

以前は`catchIf`、`catchFilter`、`match`、`matchEffect`、`matchCause`、`flip`、`sandbox`などが一覧に無く、名前を変えるだけで同じ握りつぶしが書けました。`node_modules/effect`のバージョンを上げて、エラーを受ける関数が増えたら、`oxlint.config.ts`の`SWALLOWING`と`MATCHING`に足します。

例外は2つです。

- `src/entrypoints/extension/commands.ts`では、失敗を通知に変えるので、`catchCause`だけを許します
- `src/layers/web`では、`match`の仲間だけを許します。`effect/ui`の`Command`は失敗しない処理しか受け取らず、成功と失敗のどちらもMessageに変えるのが決まった書き方だからです

`catchTag`で受けて通知を出す書き方は、fallowの`ARCH-NOTIFY-001`が`vscode.window.showErrorMessage`の呼び出しで止めます。`import { Effect as Fx }`のように別の名前で読む書き方は止まりません。

### `no-restricted-properties`: `src`で`Effect.run…`を禁止

`Effect.runPromise`や`Effect.runFork`をあちこちで呼ぶと、ロガーの付いていない実行環境で動いてログが消え、`deactivate`でも止まりません。実行する場所を次の3か所に限りました。

- 拡張機能: `extension.ts`が作る`ManagedRuntime`。層の中でEffectを動かす時は、`layers/vscode/index.ts`の`runnerOf`が返す`run`か`start`を使います
- 書き出しスクリプト: `src/layers/node/cli-result.ts`の`runCommand`
- HTMLのビューア: `src/entrypoints/web/viewer.ts`

### `src`で外との通信、`process.env`、同期のファイル操作を禁止

`no-restricted-globals`で`fetch`、`XMLHttpRequest`、`WebSocket`、`EventSource`を、fallowの`architecture.rules.json`(ARCH-NETWORK-001)で`node:http`や`effect/http`などの通信のモジュールを、`node/no-process-env`で`process.env`を、`node/no-sync`で`readFileSync`などを、`src`で禁じます。拡張機能もスキルの書き出しスクリプトも外と通信せず、設定はVS Codeの設定から、ファイルは`FileStore`から非同期に読みます。エージェントが手近な書き方で、この設計を迂回しないようにしました。

`effect/http`は`fetch`を内部で呼ぶので、`no-restricted-globals`では止まらず、モジュールの読み込みで止めます。`scripts`と`e2e`は、手元とCIで動くツールなので掛けません。`globalThis.fetch`や`const { env } = process`のように、名前を直に書かない形は止まりません。

### 抜け道と書き方の規則

`typescript/no-explicit-any`、`no-empty`、`typescript/no-empty-function`、`complexity`(上限15)、`unicorn/filename-case`(ケバブケース)、`import/no-default-export`を有効にしました。`oxlint.config.ts`、`vitest.config.ts`、`playwright.config.ts`、Playwrightの`globalSetup`は、ツールが既定のexportを求めるので、名指しで`import/no-default-export`から外します。`new Function`は、既存の`typescript/no-implied-eval`が止めるので、`no-new-func`は足していません。

次の規則は入れていません。

- `unicorn/throw-new-error`: Effectの`Schema.TaggedError`のクラスの宣言を誤って違反にするため
- テストを飛ばす時にIssueの参照を求める規則: vitestの`no-disabled-tests`と`no-focused-tests`がテストを飛ばすこと自体を止めます。Playwrightの`test.fixme`には理由の文を必須の引数として書いています
- 外部のクライアントの直接の生成を禁じて共通のラッパーに寄せる規則、並列数の上限、エラーの分類: 外と通信しないので、包む対象がありません。並列数は`Effect.forEach`の`concurrency`で、エラーの分類はEffectの型付きのエラーで扱います

### `no-empty-pattern`: `e2e/fixtures.ts`で、引数の空のオブジェクトの分割代入を許す

Playwrightは、fixtureの関数の1つ目の引数の分割代入を読んで、依存するfixtureを決めます。何にも依存しないfixtureは`({}, use) => …`と書くしかなく、別の名前の引数にすると実行時にエラーになります。引数でない空の分割代入は、`e2e/fixtures.ts`でも止まります。

### `no-restricted-imports`: テストで`@tanstack/oracles`の`oracleProperty`を直接使うことを禁止

法則には、わざと間違えた答えを拒むことを確かめる`calibrations`が必要です。`@tanstack/oracles`では省略できるので、`src/layers/test/oracles.ts`に`calibrations`を必須の引数にした`oracleProperty`を置き、テストはそちらを使うようにしました。

### `no-restricted-properties`: `src`で`JSON.parse`を禁止(`core/json-reader.ts`を除く)

外から入るJSONは、使う前に解析して型の付いた値にします。`core`と`services`では`json-reader.ts`の読み取り関数で、`layers`と`entrypoints`ではEffectの`Schema.fromJsonString`で読みます。`JSON.parse`の結果を手で確かめる書き方を塞ぐためです。テストは作った値を読み戻すので、掛けません。

### `no-restricted-imports`: 層ごとに、読んでよい外のモジュールだけを挙げる

層が読んではいけないモジュールは、以前は`architecture.rules.json`に名前を並べて禁じていました(`ARCH-LAYER-001`から`003`と`ARCH-EXTERNAL-001`)。この形では、新しく足したパッケージや、一覧に無い`node:sqlite`や`node:fs/promises`のようなモジュールが素通りします。許すものだけを挙げる形に変え、挙げていないものは全て止まるようにしました。

| 層                                               | 読んでよい外のモジュール                                                                                                                                                  |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/core`                                       | `effect`                                                                                                                                                                  |
| `src/services`                                   | `effect`                                                                                                                                                                  |
| `src/layers/vscode`、`src/entrypoints/extension` | `effect`、`vscode`、`node:crypto`、`node:os`                                                                                                                              |
| `src/layers/node`、`src/entrypoints/cli`         | `effect`と、使っているNode.jsの組み込みモジュール(`node:child_process`、`node:crypto`、`node:events`、`node:fs`、`node:fs/promises`、`node:path`、`node:timers/promises`) |
| `src/layers/test`                                | `effect`、`fast-check`、`@tanstack/oracles`                                                                                                                               |
| `src/layers/web`、`src/entrypoints/web`          | `effect`、`effect/ui`、`effect/ui/html`                                                                                                                                   |

`node:*`とまとめて許すと、`import("node:https")`のような動的な`import`で、通信のモジュールを読めてしまいます。fallowの`ARCH-NETWORK-001`は、動的な`import`を見ないためです。

名前は、読み込むモジュールの全体と比べます。`effect`を許しても、`effect/Effect`のような下のモジュールは止まります。`effect/Effect`から関数を直に読むと、`Effect.runPromise`のような関数の禁止を避けられるためです。下のモジュールを許す時は、`effect/ui`のように全体を書きます。

`src/layers/node`の外のテストと`testing`フォルダは、Effectと、テスト用に使っているパッケージだけを読めます。VS CodeとNode.jsに頼らず、`src/layers/test`のインメモリの層で確かめるためです。

`src`の中の層の向きは、引き続きfallowの`boundaries`で検査します。

### `no-restricted-globals`: `src/layers/web`で、ブラウザのグローバルを禁止

`document`、`window`、`navigator`、`location`、`localStorage`、`sessionStorage`、`crypto`と、それらに回り道で届く`globalThis`と`self`を禁じます。`effect/ui`の表示と更新は、同じModelとMessageから同じ結果を返す関数なので、ブラウザとのやりとりは`Command`に書きます。許すのは、`Command`の中身を集めた`viewer-commands.ts`と、入口の`src/entrypoints/web`だけです。

### `no-restricted-imports`: `src/core`で`effect`から読めるものを限る

`core`を純粋な関数だけに保つため、`effect`から読めるのを、値を扱う`Array`、`Order`、`Option`、`Predicate`、`Result`だけにしました。`Effect`、`Context`、`Layer`のような、外とのやりとりや手順を組むものは`services`に置きます。`Schema`も読めません。`core`の読み取りは`json-reader.ts`で行い、誤りの場所を日本語の理由で返すためです。

### `typescript/consistent-type-assertions`: `src`で`as`を禁止

`as`で型を決め付けると、解析しないまま正しい値として扱えてしまいます。値は型ガードや読み取り関数で絞ります。`as const`は禁止されません。テストでは掛けません。

### `vitest`プラグイン

テストの書き方の誤りを止めるために入れました。`no-standalone-expect`は、`@effect/vitest`の`it.effect`と`it.effect.each`もテストの本体として扱うよう設定しています。

`no-conditional-in-test`は、テストの中の`if`、三項演算子、`&&`を禁じます。条件の片側にしかアサーションが無いと、条件が外れた時に何も確かめずに成功するためです。値の型を絞る時は、vitestの`assert`を使います。

### `typescript/no-unnecessary-condition`: error

型の上で常に同じ結果になる条件と、不要な`?.`を禁じます。読み手に、起こらない場合を考えさせないためです。

### `ignorePatterns`: `examples`

`examples/`は、レビューを試すためのサンプルで、問題をわざと入れてあります(`as`による決め付け、`await`の無いPromiseなど)。このリポジトリのコードではないので、oxlintでは検査しません。同じ理由で、fallowの`ignorePatterns`とno-commentsの対象からも外しています。Markdownは、他の文書と同じく、rumdl、oxfmt、ja-spaceで検査します。

### anti-slopのJSプラグイン

[anti-slop](https://github.com/dmmulroy/anti-slop)のルールを`jsPlugins`で読み込みます。上流はnpmにパッケージを公開していないので、ソースを[tools/oxlint/anti-slop](../tools/oxlint/anti-slop/UPSTREAM.md)に写して使います。汎用のルール(`anti-slop/`)と、Effect用のルール(`anti-slop-effect/`)の両方を読み込み、下の3つを除いて全部をerrorにしています。`oxc/no-accumulating-spread`も、上流の推奨に合わせてerrorにしました。

#### `anti-slop/require-safety-comment-for-type-assertion`: off

型の決め付けのたびに、理由を書いたコメントを求める規則です。このリポジトリはTypeScriptとJavaScriptにコメントを書かないと決めている([no-comments](../scripts/lint/no-comments/README.md))ので、両方を満たせません。`src`では`as`そのものを禁じています。

#### `anti-slop/no-conditional-empty-object-spread`: off

`...(x === undefined ? {} : { x })`の形を禁じる規則です。tsconfigの`exactOptionalPropertyTypes`により、省略できるプロパティに`undefined`を入れられないので、値が無い時はキーごと省く必要があり、この形はそのための書き方です。

#### 型の無いJSONとYAMLを読む関数で、`unknown`と`typeof`の規則を外す

`src/core/json-reader.ts`、`parse-run.ts`、`findings.ts`と、`parse-run.ts`のテストの`parse-run.test.ts`、`scripts/lint/pnpm-policy/rule.ts`で、`no-unknown-parameters`、`no-unknown-returns`、`no-runtime-typeof`、`no-unsafe-dictionary-type`を外しました。

差分のレビューで、スキルが書く変更の一覧(`changes.json`)を読む`src/core/diff-spec.ts`と、そのテストの`diff-spec.test.ts`も、同じ理由で外しています。

これらは、型の無い入力を`unknown`で受け、`typeof`で確かめながら型の付いた値に変える関数です。`src/core`はEffectの`Schema`を読めないので、手書きで読む形を[docs/design.md](design.md)で決めています。`pnpm-policy`は、YAMLの設定を同じ形で読みます。読み取りの関数の外で`unknown`を受け渡す書き方は、引き続きこれらの規則で禁じます。

### `ignorePatterns`: `tools/oxlint/anti-slop`

上流との差分を比べられるよう、写したanti-slopは書き換えません。このリポジトリの書き方で検査すると直すことになるので、oxlintでは検査しません。同じ理由で、oxfmtとfallowの`ignorePatterns`と、`scripts/lint/`の検査(ja-space、no-suppress、no-commentsなど)の対象からも外しています。

## fallow([.fallowrc.json](../.fallowrc.json))

### `ignorePatterns`: `examples/**`

oxlintの`ignorePatterns`の`examples`と同じ理由です。サンプルはどこからも読まれないので、外さないと未使用のファイルとして報告されます。

### `ignoreDependencies`

`@effect/language-service`と`@oxlint/plugins`だけを入れています。1つ目はtsconfigのプラグインです。2つ目は、`oxlint.config.ts`の`jsPlugins`が読み込むanti-slopのルールが使います。どちらもimportの解析では使用を検出できません。

ここに依存を足すと未使用の依存を見逃すので、importで検出できないものだけを入れます。

### `ignoreBinaries`: `flock`

fallowは、npmのパッケージが提供しないコマンドを呼ぶコードを止めます。`src/layers/node/result-lock.ts`は、LinuxでOSの`flock`コマンドを呼びます。別々のプロセスの返信を1つずつ書くにはOSの排他が要りますが、Node.jsには`flock`のAPIが無いためです。PIDや時刻で古い排他を見分ける方式は、強制終了の後に2つのプロセスが同時に排他を外して返信を失うおそれがあるので、選びませんでした。

許すのは`flock`だけです。他のコマンドを足すと、利用者の環境に無いかもしれないコマンドへの依存を見逃します。

### `duplicates.ignore`: テストファイル

テストは、前提を揃えるために似た準備を並べます。共通化すると、個々のテストが何を確かめているかが読みにくくなるので、重複の検出から外しました。

### `ignorePatterns`: `tools/oxlint/anti-slop/**`

写したanti-slopは`ignorePatterns`で外しました。理由はoxlintの`ignorePatterns`と同じです。

### `boundaries`: `src/layers/node`のテストだけに`layers-node`を読ませる

スキルの書き出しスクリプトは、`layers/node`の`FileStore`と引数の解析を通って動きます。作業ディレクトリの外を指すパスの拒否、シンボリックリンクの扱い、引数の誤りをJSONで返すことは、実際のファイルシステムとこの層の組み合わせでしか確かめられません。テストは対象の隣に置くので、`src/layers/node`のテストを`node-tests`のゾーンに分け、このゾーンだけが同じ層を読めるようにしました。他の層のテストが`src/layers/node`を読むと、インメモリの層で足りる確認まで実際のファイルに頼るようになるので、止めます。`layers-vscode`は本物のVS Codeが必要なので、引き続きE2Eで確かめます。

同じ理由で、HTMLのビューアの`layers-web`も単体テストから読めるようにしました。`effect/ui`の`HtmlScene`は、ブラウザを使わずに画面の操作と表示を確かめられます。

### `boundaries`: テストだけが使う部品を`testing`フォルダに置く

`src/**/testing/**`を、テストファイルと同じゾーン(`unit-tests`か`node-tests`)に入れました。テストの部品が製品の層のゾーンにあると、製品のコードから読んでも止まりません。どの層からもこの2つのゾーンを読めないので、`testing`に置けば、製品のコードに混ざらなくなります。

### `boundaries`: 入口が読める層を減らす

`entrypoints-extension`から`core`と`services`は、型だけを読めます。`entrypoints-cli`は`layers-node`だけを、`entrypoints-web`は`layers-web`だけを読めます。入口に処理を書くと`core`や`services`を直に読むことになるので、読めなくすることで、組み立てと登録だけにする決まりを守らせます。

### `boundaries.calls`: `new Date()`、`performance.now`、`crypto`も禁じる

`services`では`Date.now`だけを禁じていたので、`new Date()`や`crypto.randomUUID()`で同じことが書けました。`services`では`Date`も丸ごと禁じます。`core`は、渡された時刻の文字列を`new Date(text)`で解釈するので、`Date`は許しています。

## 型検査

型検査は`tsc`ではなく`@effect/tsgo`で行います。`tsc`はEffectの診断(エラー型にbrandが無い、など)を出さないので、`tsc`が通っても`pnpm typecheck`で落ちることがあります。

### 既定で無効なEffectの診断を有効にする

[tsconfig.base.json](../tsconfig.base.json)の`diagnosticSeverity`で、既定で無効な診断のうち、次のものを有効にしています。

- `deterministicKeys`: サービスの識別子を、ファイルの場所とクラス名から決まる名前に揃える
- `globalDateInEffect`: Effectの中では、日時を`new Date`ではなく`DateTime`で扱う
- `anyUnknownInErrorContext`、`effectTryWithoutCatch`、`strictBooleanExpressions`、`unsafeEffectTypeAssertion`など: 違反を止めるために有効にしています

次の診断は有効にしていません。

- `preferEffectArray`、`preferEffectString`、`preferEffectRecord`: 標準のメソッドで十分な箇所までEffectのAPIに変えさせてしまうため
- `globalJson`、`globalDate`、`nodeBuiltinImport`、`asyncFunction`、`processEnv`、`globalConsole`、`globalTimers`、`schemaSync`: `JSON.parse`は別の規則で禁じ、時刻はすでに`Clock`から取っています。残りは、Effectを使わない層やスクリプトの書き方まで禁じてしまうためです
- `strictEffectProvide`、`newSchemaClass`、`missingPipeableSignature`、`yieldInCallArgument`、`missedPipeableOpportunity`: テストでの`Effect.provide`や、書き方の好みを禁じるため
- `unstableApiUsage`、`experimentalApiUsage`: Effect v4の安定していないAPIを使っているため
- `preferBarrelImport`、`preferNamespaceImport`: 対象のパッケージを設定しないと働かないため

### `src/layers/web`で`apiStabilityLeak`を無効にする

この診断は、安定していないAPIの型を公開する関数や値を報告します。HTMLのビューアは`effect/ui`で書いており、`effect/ui`は全てが安定していないAPIなので、部品を書き出すたびに報告されます。ビューアの層の外へは出ないので、`src/layers/web`でだけ無効にしました。

### DOMの型を使うコードを`tsconfig.web.json`で検査する

HTMLのビューアはブラウザで動くので、DOMの型が必要です。1つの設定の`lib`にDOMを足すと、拡張機能やスキルの書き出しスクリプトのコードからも`document`などの型が見え、Node.jsで動くコードがブラウザのAPIを使っても型の検査で止まりません。そこで、TypeScriptのプロジェクト参照で設定を分けました。Viteの雛形と同じ形です。

- `tsconfig.json`: ファイルを持たず、次の2つを参照するだけ
- `tsconfig.node.json`: Node.jsで動くコード、テスト、スクリプト。DOMを含めない
- `tsconfig.web.json`: `src/core`(テストを除く)、`src/layers/web`、`src/entrypoints/web`。DOMを含め、Node.jsの型を含めない
- `tsconfig.base.json`: 2つが共有するコンパイラの設定と、Effectの診断の設定

`src/core`は、`tsconfig.node.json`と`tsconfig.web.json`の両方の`include`に入れ、両方の設定で検査します。以前の`tsconfig.web.json`は、ビューアが`import`したファイルだけを検査していたので、ビューアが読まない`src/core`のファイルでは、Node.jsの型を使っても止まりませんでした。`src/core`でDOMを使えば`tsconfig.node.json`の検査で、Node.jsの型を使えば`tsconfig.web.json`の検査で止まります。

`tsconfig.node.json`と`tsconfig.web.json`は互いを参照しません。参照される側のプロジェクトのファイルは、参照する側のプログラムでは型の検査が行われないためです。以前、ルートの`tsconfig.json`をNode.jsのコードの設定にして`tsconfig.web.json`を参照し、`tsconfig.web.json`の`include`に`src/core`を書いていた時は、`src/core`がDOMを含む設定でしか検査されず、ミューテーションテストの型検査も`src/core`のミュータントの型の誤りを見つけられませんでした。

`pnpm typecheck`は`tsgo -b`で両方を検査します。oxlintの型を使う規則も、参照をたどって各ファイルの設定を使います。ミューテーションテストの`@mizchi/mutator`は、`mutator.config.json`の`typecheckTsconfig`で`tsconfig.node.json`を使ってミュータントを型検査します。変異させる`src/core`と`src/services`が、どちらもこの設定のファイルだからです。

## アーキテクチャの規則([architecture.rules.json](../architecture.rules.json))

どの層が外のどのモジュールを読めるかは、oxlintの`no-restricted-imports`で決めます。ここには、`src`の全体で禁じる通信のモジュールと、VS CodeのAPIの呼び出しの規則を置きます。fallowは、`import`をたどって呼び出す先を決めるので、`import { window } from "vscode"`のような書き方も同じ規則で止まります。

- `ARCH-NOTIFY-001`: `vscode.window.showErrorMessage`を呼べるのは、`src/entrypoints/extension/commands.ts`だけです。型付きのエラーを通知に変える場所を1つにするという決まりは、以前は`AGENTS.md`の文章でしか守れませんでした
- `ARCH-ENTRY-001`: `src/entrypoints/extension`では、`commands.ts`を除いて、VS CodeのAPIを呼べません(`new vscode.Range(…)`も含みます)。`vscode.window.activeTextEditor`のように、呼ばずに読むだけの書き方は止まりません。コマンドの処理が入口に書かれていたので、`src/layers/vscode`へ移し、戻らないようにしました

fallowの規則が掛かるのは、入口からたどれるファイルだけです。どこからも読まれないファイルは、未使用のファイルとして別に報告されます。
