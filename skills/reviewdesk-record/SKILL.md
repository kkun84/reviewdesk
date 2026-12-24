---
name: reviewdesk-record
description: コードレビューの指摘を検証し、レビュー時点のファイルの中身と一緒に、Reviewdeskのビューアで見られる結果ファイル(.reviewdesk.sarif)としてワークスペースに保存する。利用者が/reviewdesk-recordを送ったかReviewdesk形式での保存を明示的に頼んだ時か、他のスキルから名前で指定された時だけ使う。通常のコードレビューでは使わない。
argument-hint: "[レビューの対象か、保存したいレビュー結果]"
---

# reviewdesk-record

既にあるレビューの結果か、頼まれてこれから行うレビューの指摘を、同梱のスクリプトで検証して保存する。他のスキルから呼ばれた時は、そのスキルが決めた対象と指摘ファイルを使う。

ワークスペースの最上位のフォルダで、`sh <このスキルのフォルダ>/scripts/reviewdesk.sh`を動かす。WindowsのPowerShellでは`powershell -NoProfile -ExecutionPolicy Bypass -File <このスキルのフォルダ>/scripts/reviewdesk.ps1`を動かす。引数なしで動かすと、使い方が出る。出力はJSONで、`ok`が`false`なら`error`を全て直して実行し直す。

渡すファイルと、取り出したリビジョンは、OSの一時フォルダの下に作った作業フォルダに置き、終わったら消す。

## 対象を渡す

ファイルとフォルダは`--target`で渡す。対象が決まらない時は、推測せずに利用者に尋ねる。作業ツリーを対象にする時は、保存が終わるまでファイルを編集しないよう利用者に伝える。

2つの状態の間の差分は、次の物で渡す。

- `--diff`: パスが状態のフォルダからの相対パスになるunified diff
  - Git: `git diff --no-color --no-ext-diff --no-prefix -M <変更前> [<変更後>]`。ブランチは`<マージ先>...<ブランチ>`で、変更前は分岐点になる。未追跡のファイルは入らないので、`--no-index /dev/null <ファイル>`の出力を足す
  - SVN: `svn diff -r <変更前>`。`--git`は付けない
- `--changes`: `schemas/changes.schema.json`に従うJSON。差分に出たテキストファイルを全て書き、バイナリファイルは書かない。`git@host:owner/app.git`は`ssh://git@host/owner/app.git`と書く
- `--before-dir`、`--after-dir`: コミットやリビジョンから取り出したファイルのフォルダ。ワークスペースの中のフォルダを比べる側には付けない

## 指摘を書いて保存する

`schemas/findings.schema.json`に従うJSONに書く。観点のファイルに沿ったレビューでは、指摘が無い観点も含めて、観点1つにつき1ファイルを作る。

- 差分のレビューでは、追加か変更をした行にだけ付けられる。問題が他の所にある時は、原因になった変更の行に付け、問題の場所を`message`に書く
- `fix`は、直し方が指摘の行の中だけで1つに決まる時に付ける

対象の引数も付けて`validate`を実行し、通ったら`save`で保存する。終えられなかった観点は、`--unfinished-criterion`で渡し、指摘ファイルを渡さない。拡張機能の設定`reviewdesk.historyFolder`を変えたワークスペースでは、`--history`に同じ値を付ける。

最後に、結果ファイルのパス、指摘の件数、終えられなかった観点を利用者に伝える。指摘の中身はビューアで見られるので、並べない。
