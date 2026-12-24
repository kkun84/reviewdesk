# AGENTS.md

レビュー観点のMarkdownで並列にコードレビューするスキルと、その結果のビューアを持つVS Code拡張機能です。

- コマンドは`nix develop`の中で動かします。終える前に`pnpm check`と、`nix develop .#e2e`の中の`pnpm test:e2e`を通します。決まりに反すると、直し方が表示されます
- 検査は避けません。設定を変えるなら、理由を設定の隣に書きます。インストールが通らない時は、設定も引数も緩めずに報告します
- 今の作りに継ぎ足さず、目的に合う形へ作り直し、不要になったコード、テスト、文書、互換のための分岐を同じ変更で消します
- 今ある機能と今起きている問題のためだけに書きます
- `src/core`か`src/services`を変えたら、`pnpm mutation:diff`で、テストが足りないのかコードが不要なのかを見直します。テストは呼び出す側から見える振る舞いを確かめ、`mutator accept`は等価なミュータントだけに使います
- Effect v4のAPIは、記憶に頼らず`node_modules/effect/src`と`node_modules/effect/ai-docs`で確かめます
