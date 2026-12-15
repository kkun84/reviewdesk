# Swarm Review

レビュー観点のMarkdownファイルを全部使って、エージェントのスキルでソースコードを並列にレビューし、結果を保存して後から見るためのVS Code拡張機能です。

- チャットで`/swarm-review`を送ると、観点ファイル1件につきサブエージェントを1体起動し、同時に最大10体でレビューします
- 結果は実行1回を1つのファイル(`.review-history/<実行ID>.swarm-review.sarif`)にして、ワークスペースに保存します。レビュー中の作業ファイルはOSの一時フォルダに置き、終わったら消します。形式はSARIF 2.1.0で、[docs/review-run-format.md](docs/review-run-format.md)にあります
- 「レビュー履歴」ビューやエクスプローラーから結果ファイルを開くと、JSONではなくレビューの概要が開き、そこからレビュー時点のコードを読み取り専用で開いて指摘をコメントで見られます。元のファイルを編集しても、指摘の位置はずれません
- 指摘のコメントに返信し、GitHubのissueと同じように、完了としてクローズ、予定なしとしてクローズ(理由を書く)、再オープンができます。返信と状態は結果ファイルに書き足します
- エージェントが指摘に付けた修正案を、コメントで差分として見て、今のファイルにそのまま当てられます
- チャットで`/swarm-review-respond`を送ると、エージェントが対応を求める指摘を直し、指摘ごとに何をしたかを返信します
- ファイルやフォルダのほか、GitやSVNのブランチ、コミット、リビジョン、未コミットの変更の差分をレビューできます。差分は差分ビューで開き、変更後の側の変更された行に指摘を出します
- GitHubのプルリクエストでは、GitHub Actionsでレビューし、変更された行にレビューコメントを付けられます。使い方は「GitHubのプルリクエストでレビューする」にあります
- [Review Board](https://www.reviewboard.org/)を使っている所では、差分のレビューの指摘を、レビュー依頼の変更された行にレビューコメントとして投稿できます。使い方は「Review Boardのレビュー依頼に投稿する」にあります

## 使い方

1. レビュー観点のMarkdownファイル(観点ファイル)を、ワークスペースの`review-criteria`フォルダに置きます。1ファイルが1観点です。サブフォルダに分けても構いません。書き方は「観点ファイルの書き方」にあります
2. チャットで`/swarm-review`を送り、続けて対象を書きます。例: `/swarm-review src/app`、`/swarm-review mainとの差分`、`/swarm-review release/v1ブランチとrelease/v2ブランチの差分`
3. 終わると、アクティビティバーの「Swarm Review」の「レビュー履歴」に実行が増えます。実行の行を選ぶか、`*.swarm-review.sarif`のファイルを直接開くと、実行の概要が開きます。ツリーか概要からファイルを選ぶとレビュー時点のコード(差分のレビューでは差分ビュー)が開き、そのファイルの指摘がエディタのコメントとパネルの「コメント」に出ます。今のファイルと見分けられるよう、タブの名前は「main.c (レビュー2026-12-11 17:13)」になります

- 観点フォルダを変える時は、依頼に書きます(例: `観点はdocs/review`)
- マルチルートのワークスペースでは、フォルダごとに履歴を表示します。スキルは、エージェントが作業するフォルダに保存します
- 履歴フォルダは設定`swarmReview.historyFolder`で変えられます。フォルダごとに設定できます。ワークスペースフォルダの中の相対パスで書きます。そうでない時は既定の`.review-history`を使い、「レビュー履歴」ビューの上にそのことを出します。バージョン管理には入れないでください(SVNは`svn:ignore`、gitは`.gitignore`)
- スキルはNode.jsで書き出しスクリプトを動かします。エージェントのターミナルで`node`が使える必要があります

### 観点ファイルの書き方

先頭にYAMLのフロントマターを置き、観点の題と説明を書きます。その後の本文に、何を指摘し何を指摘しないかを書きます。レビューの担当者は、フロントマターを含めて観点ファイルを全部読みます。

```markdown
---
shortDescription: 命名
fullDescription: 変数、関数、引数の名前から、その役割が読み取れるかを見る。
helpUri: https://example.com/review-guide/naming
---

# 命名

## 指摘するもの

- 一時的な名前(`tmp2`、`data`など)のまま、長い範囲で使っている変数
```

| 項目               | 決まり                                    |
| ------------------ | ----------------------------------------- |
| `shortDescription` | 必須。観点の題。履歴ビューに出る          |
| `fullDescription`  | 必須。観点の説明                          |
| `helpUri`          | 任意。観点を詳しく説明したページの絶対URI |

`shortDescription`と`fullDescription`は、Markdownの記号を使わない文で1024文字までで書きます。フロントマターにこの3つ以外の項目があったり、フロントマターが無かったりすると、レビューを始める前に誤りを全部挙げて止まります。結果ファイルのどこに入るかは[docs/review-run-format.md](docs/review-run-format.md)にあります。

### 既知の問題

- 拡張機能から配布したスキルが同梱のスクリプトを実行できるかは、エージェント製品がスキルのフォルダの場所をエージェントに渡すかによります。VS CodeのCopilotで動くことは、実機で確かめていません

## GitHubのプルリクエストでレビューする

このリポジトリは、GitHub Actionsのアクション(`action.yml`)にもなっています。プルリクエストを作ると、Copilot CLIを非対話で動かしてスキルを呼び、マージ先との分岐点からプルリクエストの先頭までの変更をレビューします。GitHubのプルリクエストの「Files changed」と同じ三点の差分です。指摘は[reviewdog](https://github.com/reviewdog/reviewdog)が、変更された行へのレビューコメントとして`github-actions[bot]`の名前で投稿します。コメントには返信でき、1件ずつ解決にできます。結果ファイルとCopilot CLIのセッションの記録は、Actionsの成果物(`swarm-review-<実行のID>-<試行の回数>`)に残ります。

レビューするリポジトリに、次のワークフローを置きます。観点ファイルは、そのリポジトリの`review-criteria`フォルダに置きます。

```yaml
name: Swarm Review
on:
  pull_request:
    types: [opened]
jobs:
  review:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: write
      copilot-requests: write
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: ${{ github.event.pull_request.head.sha }}
          fetch-depth: 0
          persist-credentials: false
      - uses: kkun84/swarm-review@<mainのコミットのハッシュ>
```

- `actions/checkout`には、プルリクエストの先頭のコミット(`head.sha`)と、全ての履歴(`fetch-depth: 0`)を指定します。既定のマージコミットでは、指摘の行番号がプルリクエストの差分の行番号と合わなくなります。分岐点を求めるには、マージ先の履歴が要ります
- プルリクエストを作った時だけ動かします。もう一度レビューする時は、Actionsの画面でジョブを再実行します。reviewdogは、前の実行で付けたコメントのうち、今回の結果に無く返信も無いものを消し、返信の付いたものは残します
- `pull-requests: write`はレビューコメントの投稿に、`copilot-requests: write`は`GITHUB_TOKEN`でCopilot CLIを使うのに要ります

### Copilotの利用分の請求先

既定では、Copilot CLIは`GITHUB_TOKEN`で動きます。この時の請求先はリポジトリの持ち主によって変わります。

| リポジトリの持ち主 | 請求先と条件                                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| 個人のアカウント   | その人のCopilotのプラン。Copilotのプランを持っている必要があります                                                    |
| Organization       | Organization。Organizationのポリシー「Allow use of Copilot CLI billed to the organization」を有効にする必要があります |

請求先を別の人にする時は、Copilotのプランを持つ人が、権限「Copilot Requests」を付けたfine-grained personal access tokenを作り、リポジトリのシークレットに登録して`copilot-token`に渡します。この時は`copilot-requests: write`は要りません。

### 入力

| 入力                | 既定                                 | 内容                                                                           |
| ------------------- | ------------------------------------ | ------------------------------------------------------------------------------ |
| `criteria`          | `review-criteria`                    | 観点フォルダ。ワークスペースからの相対パス                                     |
| `base`              | `github.event.pull_request.base.sha` | マージ先のコミット。このコミットとHEADの分岐点からHEADまでの変更をレビューする |
| `copilot-token`     | `github.token`                       | Copilot CLIが使うトークン                                                      |
| `github-token`      | `github.token`                       | reviewdogがレビューコメントを投稿するトークン                                  |
| `model`             | 空(Copilot CLIの既定)                | Copilot CLIのモデル                                                            |
| `max-ai-credits`    | 空(上限なし)                         | 1回のレビューで使うAIクレジットの上限                                          |
| `copilot-version`   | `1.0.120`                            | `@github/copilot`のバージョン                                                  |
| `reviewdog-version` | `v0.21.3`                            | reviewdogのバージョン                                                          |

出力`result-file`は、ワークスペースに保存した結果ファイルのパスです。

### 安全のための注意

エージェントは、プルリクエストの中身を読み、ツールを確認なしで使い(`--allow-all-tools`)、Copilot CLIのトークンを環境変数に持って動きます。フォークからのプルリクエストでは、`GITHUB_TOKEN`は読み取りの権限だけになり、`pull-requests: write`と`copilot-requests: write`が付きません。`pull_request_target`に変えると、外部の人が書いた変更をこの条件のエージェントに読ませることになるので、変えないでください。

## 指摘への対応を記録する

指摘ごとに、オープン、クローズ(完了)、クローズ(予定なし、理由が要る)の状態と、返信を結果ファイルに書き足せます。状態の名前はGitHubのissueに合わせています。対応を求めるのは`error`と`warning`のオープンの指摘で、`note`は求めません。

VS Codeでは、指摘のコメントで次のとおりです。返信を書いた人の名前には、OSのユーザー名を使います。

- 返信欄の下に、GitHubのissueと同じく「返信」とクローズのボタンが並びます。「返信」は、状態を変えずに返信を足します。「完了としてクローズ」は、返信欄の文をクローズのコメントにして完了としてクローズします。文が空でもクローズします。「予定なしとしてクローズ」は、返信欄の文を理由にして予定なしとしてクローズします。返信欄が空の間は、「返信」と「予定なしとしてクローズ」は押せません
- クローズした指摘は、コメントの見出しの「再オープン」でオープンに戻します。クローズした指摘のコメントは、ファイルを開いた時は畳んであります。行の左のコメントの印を押すと開きます
- レビューした後にファイルの指摘の行を変えたか消した時は、コメントの見出しに「古い指摘」と出ます。ファイルが無くなった時は「古い指摘(ファイルが無い)」と出ます。ファイルを保存し直すたびに判定し直します
- コメントの見出しの「今のファイルで開く」で、ワークスペースの今のファイルを指摘の行で開きます。指摘の行が上下にずれただけなら、ずれた先の行で開きます
- 修正案のある指摘は、コメントに修正案の説明と、指摘の行をどう置き換えるかの差分が出ます。コメントの見出しの「修正案を当てる」で、ワークスペースの今のファイルの指摘の行を修正案の行に置き換えます。保存はしません。指摘の行がレビューの後に変わった時は、このボタンは出ません。当てても状態は変わらないので、確かめてから「完了としてクローズ」を押します
- 「レビュー履歴」の実行の行に、「要対応2件 · src · 5件 / 4ファイル」のように、対応を求める指摘の数、対象、指摘とファイルの数を出します。対応を求める指摘が無くなると、行のアイコンが合格の印に変わります
- 実行の行を右クリックし、「結果をコピー」で結果ファイルをクリップボードにコピーします。ほかの人が返信した結果をクリップボードに入れて「クリップボードから返信を取り込む」を選ぶと、その返信を同じ実行の結果ファイルに足します。別の実行の結果は取り込みません

書き出しスクリプトでは次のとおりです。

```sh
node <スキルのフォルダ>/scripts/swarm-review.mjs findings .review-history/<実行ID>.swarm-review.sarif
node <スキルのフォルダ>/scripts/swarm-review.mjs reply --finding <指摘のguid> --author <名前> --state not_planned --message <予定なしとしてクローズする理由> .review-history/<実行ID>.swarm-review.sarif
node <スキルのフォルダ>/scripts/swarm-review.mjs table --output review.csv .review-history/<実行ID>.swarm-review.sarif
```

- `findings`は、指摘ごとのguid、ファイル、ワークスペースで直すファイル、行、観点、重さ、状態、理由、返信と、対応を求める指摘の数をJSONで出します。変更後をコミットかリビジョンにした差分のレビューでは、ワークスペースで直すファイルは出ません。ワークスペースで直すファイルがある指摘には、今のファイルでの位置(`anchor`)も出ます。指摘の行が変わっていなければ今の行、変わったか消えていれば`outdated`、ファイルが無ければ`deleted`です
- `reply`は、指摘に返信を1つ足して、同じ結果ファイルを置き換えます。`--state`に`open`(再オープン)、`completed`(完了としてクローズ)、`not_planned`(予定なしとしてクローズ)を付けると状態も変わります。エージェントが書く時は`--agent`を付けます
- `table`は、指摘の一覧をCSVファイルに書き出します。列はファイル、行、観点、重さ、指摘の文、状態、理由、対応した人、日時です。対応した人と日時は、クローズした返信のものです。日時は、書き出した計算機の現地の時刻で`2026-12-11 17:13`の形にします。ExcelでそのままUTF-8として開けるようにBOMを付けます。`=`、`+`、`-`、`@`で始まるセルは、Excelが式として扱わないように先頭に`'`を付けます

### 指摘をエージェントに直させる

チャットで`/swarm-review-respond`を送ると、エージェントが結果ファイルの指摘を直し、指摘ごとに何をしたかを返信します。結果ファイルを付けない時は、`.review-history`の最も新しい結果を使います。

- 対応を求める指摘(`error`と`warning`のオープン)を直し、完了としてクローズします。直さない指摘は、先に「予定なしとしてクローズ」で理由を書いておきます
- `note`は、返信か依頼の文で直すよう書いた指摘だけ直します
- 古い指摘は直さず、今のコードを読んで分かったことを返信します
- 直せない指摘や直すと危ない指摘は、理由を返信してオープンのまま残します。エージェントは予定なしとしてクローズしません
- コミットはしません。直した結果を差分で確かめてからコミットしてください

## Review Boardのレビュー依頼に投稿する

差分のレビューの結果を、Review Boardのレビュー依頼にレビューとして投稿できます。指摘は1件ずつ、レビュー依頼の差分の変更された行にコメントとして付きます。`error`と`warning`の指摘は課題(issue)を開き、`note`は開きません。Review Board 8.1で、SVNとGitのリポジトリで確かめました。Review Boardのサーバーは、このリポジトリでは用意しません。

1. Review Boardに投稿用のユーザーを作り、そのユーザーでログインして、アカウントの設定の「API Tokens」でAPIトークンを作ります。人のユーザーのトークンでも投稿できますが、その人の名前でレビューが付きます
2. エージェントが動く環境の環境変数`REVIEWBOARD_API_TOKEN`に、トークンを設定します。チャットにはトークンを書きません
3. 差分のレビューをします。例: `/swarm-review 未コミットの変更`
4. 同じ作業コピーから、レビューしたのと同じ差分でレビュー依頼を作り、公開します。例: SVNの未コミットの変更なら`rbt post`
5. チャットで、Review BoardのURLとレビュー依頼の番号を伝えて、投稿を頼みます。例: `https://rb.example.com のレビュー依頼42に、今の結果を投稿して`

エージェントは、書き出しスクリプトの`review-board`を実行します。手で実行する時は次のとおりです。

```sh
REVIEWBOARD_API_TOKEN=<トークン> node <スキルのフォルダ>/scripts/swarm-review.mjs review-board --server https://rb.example.com --review-request 42 .review-history/<実行ID>.swarm-review.sarif
```

- 投稿先は、レビュー依頼の最新の差分のリビジョンです。指摘を付ける行の内容が結果ファイルと1行でも違うと、別の差分とみなして何も投稿しません
- 指摘が1件でも差分に付けられなければ、何も投稿しません。全部を付けられた時だけ、1つのレビューとして公開します
- 投稿用のユーザーがそのレビュー依頼に下書きのレビューを持っていると、何も投稿しません。下書きを公開するか破棄してから、もう一度実行します
- 指摘が無ければ、レビューを作りません

## ブラウザーで結果を見る

VS Codeを使わずに結果を見られるよう、結果ファイルをブラウザーで見るための、1つのHTMLファイル(`swarm-review-viewer.html`)を用意しています。[GitHubのReleases](https://github.com/kkun84/swarm-review/releases)からダウンロードできます(手元では`pnpm build`で`dist/swarm-review-viewer.html`に作られます)。このファイル1つを、静的なホスティングに置くか、配ってください。

1. VS Codeの「レビュー履歴」の実行を右クリックして「結果をコピー」を選び、結果ファイル(`.review-history/<実行ID>.swarm-review.sarif`)の中身をコピーします。HTMLを開いて「クリップボードから読んで表示する」を押します。ブラウザーがクリップボードを読ませない時は、欄に貼り付けて「表示する」を押します
2. 左に、対応が要る指摘の数などの概要と、指摘の付いたファイルが並びます。対応が要る指摘の無いファイルには✓が付きます。ファイルを選ぶと、レビュー時点のコードと、各行の指摘が出ます。ファイルの名前の下のリンクで、そのファイルの指摘へ飛べます。差分のレビューでは、変更前と変更後の行を並べます。修正案のある指摘には、修正案の説明と、指摘の行をどう置き換えるかの差分が出ます。「修正案の行をコピー」で置き換え後の行をクリップボードに写し、自分のエディターで指摘の行に貼り付けて直せます
3. 上の欄に名前を入れると、指摘ごとに返信を書き、「完了としてクローズ」「予定なしとしてクローズ」「再オープン」で状態を変えられます。「予定なしとしてクローズ」には理由が要ります。返信はページの中のレビュー結果に足すだけなので、終わったら「レビュー結果をコピー」で持ち帰り、VS Codeの履歴ツリーの実行の「クリップボードから返信を取り込む」で結果ファイルに取り込みます。コピーしていない返信がある間は、ページを閉じる時と、別のレビュー結果を貼り付ける時に確かめます
4. 「レビュー結果をコピー」で、表示しているレビュー結果をクリップボードに写せます。結果は、ファイルではなく中身の貼り付けとコピーで受け渡します
5. 「表をコピー」で、指摘と対応の一覧をタブ区切りでクリップボードに写せます。そのままExcelに貼れます。列はファイル、行、観点、重さ、指摘の文、状態、理由、対応した人、日時です。日時は、ブラウザーを開いた計算機の現地の時刻です

## 構成

| 分類             | 採用したもの                                                                                                                 |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 言語とライブラリ | TypeScript 7、Effect 4                                                                                                       |
| ビルド           | rolldown（拡張機能とスキルのスクリプトはESM、HTMLのビューアーは1つのHTML）                                                   |
| 型検査           | `@effect/tsgo`（Effectの診断を含む）                                                                                         |
| lintと整形       | oxlint（型情報あり）、oxfmt、fallow、rumdl、カスタムlint 6種                                                                 |
| テスト           | Vitest（単体と結合）、TanStack Oracles（法則のテスト）、Playwright（実際のエディタでE2E）、mutator（ミューテーションテスト） |
| パッケージ       | `@vscode/vsce`                                                                                                               |
| 開発環境         | Nix flake（LinuxかWSL）、pnpm、lefthook、direnv（任意）                                                                      |
| CI               | GitHub Actions（LinuxとWindows）、CodeQL、Dependabot                                                                         |

採用しなかったものと、その理由は[docs/design.md](docs/design.md)にあります。

## 開発

```sh
nix develop          # またはdirenvで自動に
pnpm install         # Gitのフック(lefthook)も入る
pnpm check           # lint、型検査、テスト、ビルド、サイズの上限、.vsixの中身
pnpm test:e2e        # E2E。LinuxではNixの`.#e2e`シェルの中でxvfb-run -aを付ける
pnpm mutation:diff   # origin/mainから変えた行だけのミューテーションテスト
pnpm mutation        # ミューテーションテストを全件。レポートは.mutator/report/index.html
pnpm oracle:gaps     # TanStack Oraclesの法則が見分けられない変異を数える。レポートは.oracle-gaps/summary.md
pnpm package         # プレリリースの.vsixを作る。バージョンはmainのコミットの数から決まる
```

開発はLinuxかWSLの上で、Nixの開発環境で行います。Windowsでは、WSLの中でリポジトリをWSLのファイルシステム(`~/`の下)に置き、VS CodeのWSL拡張機能で開きます。`/mnt/c`の下に置くと、ファイルの読み書きが遅くなります。Windowsの上で動くことは、CIの`check (Windows)`で確かめます。

`pnpm build`が、スキルの書き出しスクリプトを`skills/swarm-review/scripts/swarm-review.mjs`に作ります。生成物なのでGitには入れません。

## ミューテーションテスト

[@mizchi/mutator](https://github.com/mizchi/mutator) で、テストが実装の変更を検出できるかを確かめます。対象は`src/core`と`src/services`です。結果はテストを見直すための指標で、テストが検出できないミュータント（生き残りと、どのテストも届かないもの）があっても失敗にはしません。

- 全件は時間がかかるので、毎回は動かしません。手元とPRでは`pnpm mutation:diff`（`mutator --since origin/main --include-test-changes`）で、変えた行と、変えたテストが届くコードだけを動かします
- 全件は`.github/workflows/mutation.yml`が1日1回動かし、スコアをジョブの概要に書きます。手動でも動かせます
- 検出できなかったミュータントの扱いは、[AGENTS.md](AGENTS.md)の完了の条件と[docs/design.md](docs/design.md)のミューテーションテストの節にあります

## リリース

mainに変更が入るたびに、CIの検査を全部通った後で、[GitHubのReleases](https://github.com/kkun84/swarm-review/releases)にプレリリース(`v0.1.<mainのコミットの数>`)を出し、`.vsix`と`swarm-review-viewer.html`を添付します。Marketplaceには公開しません。安定版はまだ出していません。

1. Releasesから、使いたいプレリリースの`.vsix`をダウンロードします
2. VS Codeの拡張機能のビューの「…」から「VSIXからのインストール」を選び、ダウンロードしたファイルを選びます

変更の一覧は[CHANGELOG.md](CHANGELOG.md)にあり、VS Codeの拡張機能のページの「変更履歴」にも出ます。各プレリリースのリリースノートには、前のプレリリースから増えた項目と、入ったプルリクエストの一覧が載ります。

プルリクエストのCIでも、`check (Linux)`のジョブが作った`.vsix`と`swarm-review-viewer.html`がActionsの実行の成果物に残ります。zipに包んでいないので、ダウンロードしたファイルをそのまま使えます。

## 文書

- [docs/review-run-format.md](docs/review-run-format.md): レビュー結果の保存形式
- [docs/design.md](docs/design.md): 設計と、採用しなかったもの
- [docs/lint-history.md](docs/lint-history.md): lintの設定を既定から変えた理由
- [CHANGELOG.md](CHANGELOG.md): 利用者に関わる変更の一覧
- [AGENTS.md](AGENTS.md): AIエージェント向けの指示
- [examples/README.md](examples/README.md): 動作確認用のサンプル。Python、C言語、TypeScript、Markdownの文書の4種類
