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

PRのCIは速い検査だけを動かします。マージの前に、最新のmainに合わせて次の2つを通し、結果をPRに書きます。

- `pnpm check`
- `pnpm test:e2e`。Linuxでは`nix develop .#e2e`の中で`xvfb-run -a pnpm test:e2e`

手元で確かめられない変更は、`gh workflow run ci.yml --ref <ブランチ>`で確かめます。mainのCIが落ちたら、直るまで他をマージしません。

`src/core`か`src/services`かそのテストを変えたら、`pnpm mutation:diff`の結果も見直します。

- 検出できないミュータントは、テストが足りないのか、コードが不要なのかを判断します
- テストを足す時は、呼び出す側から見える振る舞いを確かめます。ミュータントを落とすためだけに実装をなぞるテストは書きません
- テストのアサーションを弱めたり、テストを消したりする時は、同じ振る舞いを確かめるテストが他にあるかを確かめます
- 等価ミュータントだけを`pnpm exec mutator accept <key> --reason <理由>`で`mutator.accepted.json`に記録します。キーは`pnpm exec mutator --reporter agent`の`gaps[].key`にあります

## ツールが止める決まり

コメント、層の向き、エラーの扱い、依存関係のバージョンなどの決まりは、`pnpm check`が破った箇所と直し方を示して止めます。決まりは`oxlint.config.ts`、`.fallowrc.json`、`architecture.rules.json`、`scripts/lint`と、`scripts`のテストにあります。

決まりを破りたくなったら、規則を避けずに設定を直します。理由と、採用しなかった案は、プルリクエストの説明に書きます。新しい決まりは、文章で足す前に、型、lint、テストで止められないかを考えます。

## ツールでは止められない決まり

- 変更する時は、今の作りに継ぎ足さず、目的に合う形へ根本から作り直します。古い作りとの互換のためのコードや、移行のための分岐は残しません
- 作りを変えたら、古い作りのためだけにあったコード、テスト、文書、設定を同じ変更で消します
- コードは、今ある機能と今起きている問題のためだけに書きます
- 拡張機能の利用者に関わる変更(機能、設定、結果ファイルの形、表示、直した不具合)をしたら、同じ変更で`CHANGELOG.md`の`## [Unreleased]`の節に1行の項目を足します。種類はAdded、Changed、Deprecated、Removed、Fixed、Securityのどれかにし、項目は日本語で、何ができるようになったか、何が変わったかを利用者の言葉で書き、末尾にプルリクエストへのリンクを付けます。依存関係の更新、テスト、CI、lint、文書だけの変更は書きません。コミットの一覧を貼りません。互換性の無い変更は項目の先頭に`**Breaking:**`を付けます
- 結果ファイル(`<実行ID>.reviewdesk.sarif`)の形を変えたら、`docs/review-run-format.md`も同じ変更で直します
- 書き出しスクリプトの動きか、指摘ファイル、変更の一覧(`changes.json`)、差分の形か読み方を変えたら、それを説明する`SKILL.md`の文も直します
- `src/entrypoints`には、`activate`とコマンドの登録だけを書きます
- テストの部品は、`testing`フォルダか`src/layers/test`に置きます
- インストールが通らない時は、`pnpm-workspace.yaml`の設定、`scripts/lint/pnpm-policy`の例外の一覧、コマンドの引数を緩めずに報告します
- 型と設計の原則の当てはめ方は[docs/design.md](docs/design.md)の「型と設計の原則」の節に、テストの置き場所と書き方、TanStack Oraclesの法則の書き方は「テスト」の節に従います
