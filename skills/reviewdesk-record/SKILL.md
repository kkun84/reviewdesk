---
name: reviewdesk-record
description: コードレビューの指摘を検証し、レビュー時点のファイルの中身と一緒に、Reviewdeskのビューアで見られる結果ファイル(.reviewdesk.sarif)としてワークスペースに保存する。利用者が/reviewdesk-recordを送ったかReviewdesk形式での保存を明示的に頼んだ時か、他のスキルから名前で指定された時だけ使う。通常のコードレビューでは使わない。
argument-hint: "[レビューの対象か、保存したいレビュー結果]"
---

# reviewdesk-record

レビューの指摘をJSONの指摘ファイルに書き、同梱のスクリプトの`validate`で検証し、`save`で結果ファイルにする。

- 他のスキルから呼ばれた時は、そのスキルが決めた対象と指摘ファイルを使う
- 利用者から直接頼まれた時は、既にレビューの結果があればそれを保存する。無ければ、対象をレビューしてから保存する

## スクリプト

このSKILL.mdと同じフォルダの`scripts/`にある。Linux、macOS、Git Bashでは`reviewdesk.sh`を、WindowsのPowerShellでは`reviewdesk.ps1`を使う。引数と出力はどちらも同じで、以下の例は`reviewdesk.sh`で書く。

```sh
sh <このスキルのフォルダ>/scripts/reviewdesk.sh validate --target src --findings <指摘ファイル>
```

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File <このスキルのフォルダ>/scripts/reviewdesk.ps1 validate --target src --findings <指摘ファイル>
```

- ワークスペースの最上位のフォルダを作業ディレクトリにして実行する
- 引数には全て`--名前`を付ける
- 出力はJSONである。終了コードは、成功が0、入力の内容かファイルの読み書きの誤りが1、引数の誤りが2である。`ok`が`false`なら、`error`に誤りが1行に1つずつ全部入るので、全て直してから実行し直す

スクリプトに渡す指摘ファイル、差分、変更の一覧、取り出したリビジョンは、OSの一時フォルダの下に作った作業フォルダに置く。

## 手順

### 対象を決める

| 種類           | 対象                                                          | 渡す引数                                                       |
| -------------- | ------------------------------------------------------------- | -------------------------------------------------------------- |
| パスのレビュー | ワークスペースの中のファイルとフォルダ                        | `--target <パス>`を対象の数だけ                                |
| 差分のレビュー | GitやSVNのリビジョン、作業ツリー、フォルダのうち2つの間の差分 | `--diff`、`--changes`と、必要なら`--before-dir`、`--after-dir` |

ワークスペース全体のレビューは`--target .`とする。対象が依頼や呼び出し元のスキルから決まらない時は、推測せずに利用者に尋ねる。

作業ツリーやワークスペースの中のフォルダを対象にする時は、保存が終わるまでファイルを編集しないよう利用者に伝える。`save`が保存する時点のファイルの中身を結果ファイルに入れるので、途中で編集すると指摘の位置がずれる。差分のレビューでは、指摘のあるファイルが差分と違えば、`validate`と`save`がファイルと行を示して断る。その時は、差分と変更の一覧を作り直し、指摘の行を確かめ直す。

### 差分のレビューでは、差分と変更の一覧を作る

変更前と変更後の状態を決める。2つの状態は、それぞれ独立に次のどちらかである。

- リビジョン: GitのコミットやSVNのリビジョン。その時点のファイルを作業フォルダの下に取り出し、変更前なら`--before-dir`、変更後なら`--after-dir`で渡す
- フォルダ: ワークスペースの中のフォルダ。今の作業ツリーは`.`とする。スクリプトが直接読むので、`--before-dir`や`--after-dir`は渡さない

#### 差分を作る

差分は、パスが2つの状態のフォルダからの相対パスになるunified diffで書く。`a/`や`b/`は付けない。Windows PowerShellのリダイレクトとパイプは文字コードを変えるので、Gitでは`--output=<差分>`を付け、SVNでは`cmd /c`の中でリダイレクトして書く。

| 比べるもの                        | 差分の作り方                                                                                          |
| --------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Gitのブランチとマージ先           | `git diff --no-color --no-ext-diff --no-prefix -M <マージ先>...<ブランチ>`。変更前の状態は2つの分岐点 |
| Gitの2つのコミット                | `git diff --no-color --no-ext-diff --no-prefix -M <変更前> <変更後>`                                  |
| Gitのコミットと作業ツリー         | `git diff --no-color --no-ext-diff --no-prefix -M <変更前>`。未追跡のファイルは入らない               |
| SVNのリビジョンと作業コピー       | `svn diff -r <変更前>`。`--git`は付けない                                                             |
| ワークスペースの中の2つのフォルダ | どのツールで作ってもよい。`---`と`+++`の行のパスを、それぞれのフォルダからの相対パスに直す            |

#### 変更の一覧を書く

差分に出たテキストファイルを全て、`schemas/changes.schema.json`に従うJSONに書く。バイナリファイルは載せない。

```json
{
  "before": {
    "repositoryUri": "https://github.com/example/app.git",
    "revisionId": "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0",
    "branch": "main",
    "label": "main (a1b2c3d)"
  },
  "after": { "folder": ".", "label": "作業ツリー" },
  "changes": [
    { "status": "modified", "before": "src/app/main.c", "after": "src/app/main.c" },
    { "status": "renamed", "before": "src/app/util.c", "after": "src/lib/util.c" },
    { "status": "added", "after": "src/app/new.c" },
    { "status": "deleted", "before": "src/app/old.c" }
  ]
}
```

- `before`と`after`には、リビジョンなら`repositoryUri`と`revisionId`を、フォルダなら`folder`を書く。`branch`と`label`は省略できる。`label`はビューアに出す名前
- `repositoryUri`は絶対URIで書く。`git@host:owner/app.git`は`ssh://git@host/owner/app.git`に直し、パスワードやトークンが入っていれば取り除く。リモートの無いリポジトリは`file:///`とリポジトリのフォルダの名前で書く(`file:///app`)。残っていれば、スクリプトが認証情報と手元のフォルダの場所を除いて保存する
- `changes[]`のパスは、それぞれの状態のフォルダからの相対パス

作り終えたら、`--findings`を付けずに`validate`を実行し、差分と変更の一覧に誤りが無いことを確かめる。

```sh
sh <このスキルのフォルダ>/scripts/reviewdesk.sh validate --diff <差分> --changes <変更の一覧> --before-dir <変更前を取り出したフォルダ>
```

### 指摘ファイルを作って検証する

`schemas/findings.schema.json`に従うJSONに指摘を書く。

```json
{
  "criterion": { "file": "review-criteria/naming.md" },
  "findings": [
    {
      "file": "src/app/main.c",
      "startLine": 42,
      "startColumn": 5,
      "endColumn": 9,
      "level": "warning",
      "message": "変数名tmp2は役割が読み取れない。"
    },
    {
      "file": "src/app/util.c",
      "startLine": 12,
      "endLine": 13,
      "message": "使っていない変数tmpを宣言している。",
      "fix": { "description": "tmpの宣言を消す", "lines": [] }
    }
  ]
}
```

- 観点を書いたファイルに沿ってレビューした時は、観点1つにつき指摘ファイルを1つ作り、`criterion.file`にその観点ファイルのパスを書く。観点ファイルは、どこにあるどんなテキストファイルでもよい。ワークスペースからの相対パスか絶対パスで書く。ワークスペースの外の観点ファイルの絶対パスは、結果ファイルにそのまま残る
- 観点の題は、観点ファイルのフロントマター、先頭の見出し、ファイル名の順に自動で決まる。フォルダの中の`SKILL.md`は、ファイル名の代わりにそのフォルダの名前を使う。ワークスペース直下の`SKILL.md`の題は`SKILL`になる。別の題にする時だけ`criterion.title`を書く
- 観点ファイルを使わなかった時は、`criterion`を省き、全ての指摘を1つの指摘ファイルに書く
- 指摘が無くても、`findings`を空の配列にした指摘ファイルを作る
- `file`は、パスのレビューではワークスペースから、差分のレビューでは変更後の状態のフォルダからの相対パス
- 差分のレビューの指摘は、差分で追加か変更をした行にだけ付けられる。問題が他の行や他のファイルにある時は、原因になった変更の行に付け、問題の場所を`message`に書く
- 行と列は1から数える。列はUTF-16のコード単位で数え、`endColumn`は範囲の最後の文字の次の列
- `level`は`error`、`warning`、`note`のどれかで、省くと`warning`になる。`error`と`warning`は対応を求める指摘、`note`は求めない指摘
- `message`と`fix.description`には、MarkdownやHTMLを使わない
- `fix`は、直し方が指摘の行の中だけで1つに決まる時に付ける。`lines`は、指摘の範囲にある行の全体を置き換える行で、空の配列は行の削除を表す。`endLine`が`startLine`より後で`endColumn`が`1`の指摘は、`endLine`の行を範囲に含まないので、置き換えるのは1つ前の行までになる。行の全体を直す指摘では、`startColumn`と`endColumn`を省く

書き終えたら、対象の引数も付けて`validate`を実行し、`ok`が`true`になるまで直す。対象の引数を付けると、指摘の行と列がファイルの中にあるかと、変更された行に付いているかも検査する。

`validate`の出力は、`ok`が`true`なら次の値を持つ。

- `findings`: 検査した指摘の件数

### 保存する

対象の引数と、検証を通った全ての指摘ファイルを付けて`save`を実行する。

```sh
sh <このスキルのフォルダ>/scripts/reviewdesk.sh save --target src --findings <指摘ファイル1> --findings <指摘ファイル2> --start-time 2026-12-11T08:13:00Z
```

- `--start-time`: レビューを始めたUTCの日時。省くと保存した日時になる
- `--unfinished-criterion <観点ファイル>`: レビューを終えられなかった観点。結果は未完了の実行として保存される。この観点の指摘ファイルは`--findings`に渡さない。全ての観点を終えられなかった時は、`--findings`を付けずに保存できる
- `--history <フォルダ>`: 保存先のフォルダ。省くと`.review-history`。依頼で保存先が指定されていれば、それを使う。指定が無く、Reviewdesk拡張機能の設定`reviewdesk.historyFolder`を変えているワークスペースでは、設定と同じ値にする

`save`の出力は、`ok`が`true`なら次の値を持つ。

- `resultFile`: 保存した結果ファイルのパス
- `successful`: 全ての観点を終えたか
- `findings`: 保存した指摘の件数

保存できたら作業フォルダを消し、結果ファイルのパスと指摘の件数、終えられなかった観点を利用者に伝える。指摘の中身はビューアで見られるので、チャットに並べない。
