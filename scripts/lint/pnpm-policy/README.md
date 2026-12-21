# pnpm-policy

pnpmの供給網対策の設定が、消されたり緩められたりしていないかを検査します。

- 対象: `pnpm-workspace.yaml`、`package.json`、`.npmrc`、`package.json`のscriptsと`lefthook.yml`とワークフローのコマンド
- 実行: `node scripts/lint/pnpm-policy/cli.ts`
- 実装: [rule.ts](./rule.ts)、[cli.ts](./cli.ts)

## 守る設定

| 設定                       | 値               | 理由                                                                                          |
| -------------------------- | ---------------- | --------------------------------------------------------------------------------------------- |
| `minimumReleaseAge`        | 10080以上        | 公開から7日未満のバージョンを入れない。乗っ取られたバージョンは数日で取り下げられることが多い |
| `minimumReleaseAgeExclude` | 下の表のみ       | 7日の決まりから外すバージョンを限る                                                           |
| `engineStrict`             | `true`           | `engines`のNode.jsとpnpmのバージョンを強制する                                                |
| `trustPolicy`              | `no-downgrade`   | 以前より信頼の低い方法で公開されたバージョンを拒む                                            |
| `blockExoticSubdeps`       | `true`           | 依存の依存がGitやURLから入るのを拒む                                                          |
| `allowBuilds`              | 下の表のみ`true` | インストールスクリプトを動かすパッケージを限る                                                |

`package.json`の`dependencies`、`devDependencies`、`optionalDependencies`と、`pnpm-workspace.yaml`の`overrides`のバージョンは、`1.2.3`の形で完全に固定します。`^`や`~`の範囲を書くと、ロックファイルを作り直した時に、検証していないバージョンが入るためです。

コマンドの`--config.<key>`、`--no-frozen-lockfile`などで、設定を一時的に上書きすることも禁止します。

## 公開から7日未満でも入れるバージョン

リポジトリの所有者が例外として認めたバージョンだけを、`rule.ts`の`ALLOWED_RELEASE_AGE_EXCLUDES`に書きます。パッケージ名だけの除外は、そのパッケージの全てのバージョンを外すので認めません。

| バージョン                                                                                        | 理由                                                                                                                | 外せる日                 |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `@mizchi/mutator@0.5.8`と、同時に公開された`@mizchi/mutator-*@0.5.8`、`@mizchi/test-impact@0.5.8` | `typecheckTsconfig`が無いと、ミューテーションテストで`src/core`のミュータントを型検査できないため(2026-12-14に許可) | 2026-12-16 12:36 UTC以降 |

外せる日を過ぎたら、`pnpm-workspace.yaml`の`minimumReleaseAgeExclude`とこの表の行を消します。

## インストールスクリプトを許すパッケージ

今はありません。

lefthookは`false`にしています。インストールスクリプトは`lefthook install`を実行するだけで、`pnpm install`の`prepare`が同じことをするためです。本体のバイナリは、`optionalDependencies`のプラットフォームごとのパッケージから入ります。

`@vscode/vsce-sign`は`false`にしています。署名はMarketplaceへの公開で使うもので、この拡張機能は公開しないためです。

## 経緯

- インストールが通らない時、設定を緩めて通すのは手軽ですが、供給網対策が黙って外れます。設定はコマンドの引数でも上書きできるので、引数も検査します。
