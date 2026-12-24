# AGENTS.md

レビュー観点のMarkdownで並列にコードレビューするスキルと、その結果のビューアを持つVS Code拡張機能です。Effect v4で書いています。設計は[docs/design.md](docs/design.md)に、結果の保存形式は[docs/review-run-format.md](docs/review-run-format.md)にあります。

## 環境

- 開発はLinuxかWSLの上で、Nixの開発環境(`nix develop`)で行います。WSLでは、リポジトリをWSLのファイルシステム(`~/`の下)に置きます
- Node.js、pnpm、Gitのフック(lefthook)は、`nix develop`と`pnpm install`で揃います。バージョンが合っているかは`pnpm check-env`で確かめます

## Learning more about Effect

This repository uses the Effect Typescript library.

Before writing any Effect code, first read `node_modules/effect/AGENTS.md`
**completely**, and follow the links in the file when required.

If you need to learn more about particular Effect apis and concepts that the
guide doesn't cover, search through the source code in `node_modules/effect/src`.

## 完了の条件

変更を終える前に、次の2つを実行し、両方が成功することを確かめます。

- `pnpm check`: lint、型検査、テストとカバレッジ、ビルド、サイズの上限、`.vsix`の中身
- `pnpm test:e2e`: 実際のエディタを起動するE2Eテスト。Linuxでは`nix develop .#e2e`の中で`xvfb-run -a pnpm test:e2e`

`src/core`か`src/services`かそのテストを変えたら、`pnpm mutation:diff`の結果も見直します。テストが検出できないミュータントがあっても失敗にはなりません。

- 検出できないミュータントは、テストが足りないのか、コードが不要なのかを判断します
- テストを足す時は、呼び出す側から見える振る舞いを確かめます。ミュータントを落とすためだけに実装をなぞるテストは書きません
- テストのアサーションを弱めたり、テストを消したりする時は、同じ振る舞いを確かめるテストが他にあるかを確かめます
- 等価ミュータントだけを`pnpm exec mutator accept <key> --reason <理由>`で`mutator.accepted.json`に記録します。キーは`pnpm exec mutator --reporter agent`の`gaps[].key`にあります

## ツールが止める決まり

次の決まりは、`pnpm check`が破った箇所と直し方を示して止めます。

| 決まり                                                                                                                 | 止めるもの                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| TypeScriptとJavaScriptにコメントを書かない                                                                             | `scripts/lint/no-comments`                                                                        |
| 警告を抑止コメントや角括弧の書き方で避けない                                                                           | `scripts/lint/no-suppress`、oxlintの`dot-notation`                                                |
| 層の向き                                                                                                               | fallowの`boundaries`                                                                              |
| 層ごとに決めた外のモジュールだけを読む(`src/core`は`effect`から値を扱うものだけ)                                       | oxlintの`no-restricted-imports`                                                                   |
| テストの部品は`testing`フォルダか`src/layers/test`に置き、製品のコードから読まない                                     | fallowの`boundaries`                                                                              |
| `src/entrypoints/extension`では、`commands.ts`を除いてVS CodeのAPIを呼ばない                                           | `architecture.rules.json`の`ARCH-ENTRY-001`                                                       |
| エラーの通知(`showErrorMessage`)は`src/entrypoints/extension/commands.ts`だけで出す                                    | `architecture.rules.json`の`ARCH-NOTIFY-001`                                                      |
| `Effect.run…`は、`src/layers/node/cli-result.ts`と`src/entrypoints/web`だけで呼ぶ                                      | oxlintの`no-restricted-properties`                                                                |
| `src/layers/web`では、`viewer-commands.ts`を除いてブラウザのグローバルを使わない                                       | oxlintの`no-restricted-globals`                                                                   |
| `src/core`、`src/services`、`src/layers/web`で`Date.now`と`Math.random`を使わない                                      | oxlintの`no-restricted-properties`、fallowの`boundaries`                                          |
| 型付きのエラーを握りつぶすEffectの関数を使わない(テスト、`commands.ts`の`catchCause`、`src/layers/web`の`match`を除く) | oxlintの`no-restricted-properties`                                                                |
| 依存関係のバージョンを完全に固定し、`pnpm-workspace.yaml`の供給網対策を緩めない                                        | `scripts/lint/pnpm-policy`                                                                        |
| Effectの診断を含めて型検査する                                                                                         | `pnpm typecheck`(`@effect/tsgo`)                                                                  |
| `pnpm check`の検査を、CIでも1つずつのステップで動かす                                                                  | `scripts/ci-steps.test.ts`                                                                        |
| `docs/review-run-format.md`と`SKILL.md`のJSONの例が、実装で読める                                                      | `scripts/docs-examples.test.ts`                                                                   |
| 書き出しスクリプトのPythonとPowerShellの実装(`scripts/runtimes`)が、Node.jsの実装と同じ結果になる                      | `scripts/runtimes-contract.test.ts`                                                               |
| 拡張機能の文言(`vscode.l10n.t`と`package.json`の`%キー%`)に、過不足なく翻訳がある                                      | `scripts/l10n.test.ts`                                                                            |
| TanStack Oraclesの法則に`calibrations`を付ける                                                                         | `src/layers/test/oracles.ts`の`oracleProperty`の型と、oxlintの`no-restricted-imports`             |
| `src/core`と`src/services`で`throw`と`try`を使わず、失敗を値で返す                                                     | `scripts/lint/errors-as-values`                                                                   |
| `catch`でエラーを受け取り、使う                                                                                        | `scripts/lint/require-catch-binding`、oxlintの`no-unused-vars`                                    |
| `src`で`fetch`などの通信、`process.env`、同期のファイル操作を直に書かない                                              | oxlintの`no-restricted-globals`、`node/no-process-env`、`node/no-sync`、`architecture.rules.json` |
| `src`で`JSON.parse`を`core/json-reader.ts`の外で使わない                                                               | oxlintの`no-restricted-properties`                                                                |
| `src`で`as`による型の決め付けをしない                                                                                  | oxlintの`typescript/consistent-type-assertions`                                                   |

決まりを破りたくなったら、規則を避けずに、設定を変える理由を[docs/lint-history.md](docs/lint-history.md)に書いてから設定を直します。新しい決まりは、文章で足す前に、型、lint、テストで止められないかを考えます。

## ツールでは止められない決まり

- 変更する時は、今の作りに継ぎ足さず、目的に合う形へ根本から作り直します。古い作りとの互換のためのコードや、移行のための分岐は残しません
- 作りを変えたら、古い作りのためだけにあったコード、テスト、文書、設定を同じ変更で消します
- コードは、今ある機能と今起きている問題のためだけに書きます
- 拡張機能の利用者に関わる変更(機能、設定、結果ファイルの形、表示、直した不具合)をしたら、同じ変更で`CHANGELOG.md`の`## [Unreleased]`の節に1行の項目を足します。種類はAdded、Changed、Deprecated、Removed、Fixed、Securityのどれかにし、項目は日本語で、何ができるようになったか、何が変わったかを利用者の言葉で書き、末尾にプルリクエストへのリンクを付けます。依存関係の更新、テスト、CI、lint、文書だけの変更は書きません。コミットの一覧を貼りません。互換性の無い変更は項目の先頭に`**Breaking:**`を付けます
- 結果ファイル(`<実行ID>.reviewdesk.sarif`)の形を変えたら、`docs/review-run-format.md`も同じ変更で直します
- スキルの指摘ファイル、変更の一覧(`changes.json`)、差分の形と読み方を変えたら、`skills/reviewdesk-record`の`SKILL.md`と`schemas/`のJSON Schemaも直します
- 書き出しスクリプトの`validate`と`save`の入出力を変えたら`skills/reviewdesk-record/SKILL.md`を、`findings`と`reply`の入出力を変えたら`skills/reviewdesk-respond/SKILL.md`を直します
- `src/entrypoints`には、`activate`とコマンドの登録だけを書きます
- インストールが通らない時は、`pnpm-workspace.yaml`の設定もコマンドの引数も緩めずに報告します
- 型と設計の原則の当てはめ方は[docs/design.md](docs/design.md)の「型と設計の原則」の節に、テストの置き場所と書き方、TanStack Oraclesの法則の書き方は「テスト」の節に従います
