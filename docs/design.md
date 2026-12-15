# 設計

Swarm Reviewの構成と、その構成にした理由を書く。

## 目的

レビュー観点のMarkdownファイルを多数使うコードレビューを、エージェントのスキルで並列に行い、結果を保存して後から読み取り専用で見られるようにする。

- レビューはスキル(`skills/swarm-review/SKILL.md`)が行う。観点1件につきサブエージェントを1体起動し、同時に最大10体で動かす。拡張機能はLanguage Model APIを使わない
- 指摘への対応はスキル(`skills/swarm-review-respond/SKILL.md`)が行う。対応を求める指摘のうち、利用者が予定なしとしてクローズしていないものを既定で直し、何をしたかを返信として書き足す。結果ファイルの読み書きは書き出しスクリプトの`findings`と`reply`だけで行い、どのエージェントでも同じSKILL.mdで動くようにする。予定なしとしてクローズすると決めるのは利用者だけなので、スキルは状態を`not_planned`にしない
- 結果は、実行1回を1つの結果ファイルにして、ワークスペースの履歴フォルダに保存する。形式は[review-run-format.md](review-run-format.md)にある
- 拡張機能は、スキルの配布と、結果のビューアーを受け持つ。ビューアーはレビュー時点のスナップショットを表示するので、元のファイルを編集しても指摘の位置がずれない
- GitHubのプルリクエストでは、リポジトリの`action.yml`がCopilot CLIでスキルを動かし、指摘をreviewdogでレビューコメントとして投稿する
- Review Boardを使っている所では、スキルの書き出しスクリプトの`review-board`が、差分のレビューの指摘をレビュー依頼にレビューコメントとして投稿する
- テストからモックライブラリを無くす。VS Codeとの境界はEffectの層で差し替える
- 規約は、文書に書く前に、型、lint、fallowの境界検査、テストで機械的に守らせる。文書に書いた規約は守られないものとして扱う

## ディレクトリ

```text
src/
  core/          純粋な計算。effectのほかに依存しない
  services/      Context.Serviceの定義と、それを組み合わせる手順
  layers/
    vscode/      VS Code APIで書いたLive実装。拡張機能で使う
    node/        Node.jsの組み込みモジュールを使うLive実装。スキルの書き出しスクリプトで使う
    test/        インメモリのTest実装
    web/         ブラウザーで動くHTMLのビューアーの画面
  entrypoints/
    extension/   拡張機能の入口。実行環境の組み立て、ビュー、コマンドの登録
    cli/         スキルの書き出しスクリプトの入口
    web/         HTMLのビューアーの入口と、1つのHTMLにまとめる元の雛形
skills/
  swarm-review/          レビューのスキル。scripts/はpnpm buildが作る
  swarm-review-respond/  指摘を直して返信するスキル。scripts/はpnpm buildが作る
e2e/
  vscode.ts      エディタの起動と後片付け
  fixtures.ts    テストに渡すフィクスチャ
  pages/         VS Codeの画面を操作するページオブジェクト
  *.spec.ts      E2Eのテスト
scripts/         ビルド、パッケージ化、自作lint
l10n/            実行時の文言の翻訳
```

## 層の向き

依存は次の向きにだけ流れる。fallowの`boundaries`と`architecture.rules.json`で検査する。

```text
entrypoints ──▶ layers ──▶ services ──▶ core
```

`core`と`services`は`vscode`にもNode.jsの組み込みモジュールにも依存させず、拡張機能とスキルの書き出しスクリプトで同じ実装を使う。拡張機能はファイルを`vscode.workspace.fs`で読み書きする。VS Codeが拡張機能に勧めるAPIで、リモートのワークスペースのファイルも同じ書き方で読め、ごみ箱へも移せる。どの層がどこに依存してよいかの一覧は、`.fallowrc.json`の`boundaries`にある

## EffectとVS Codeのつなぎ方

`entrypoints/extension`が、`activate`の中で`ManagedRuntime`を作る。コマンドの処理はすべてこの実行環境の上で動かし、`deactivate`で`ManagedRuntime`を破棄する。破棄すると、層が`Effect.acquireRelease`で確保した出力チャネルなどの資源が逆順に解放される。

`ManagedRuntime`が持つのはロガーだけである。`FileStore`と`Settings`はワークスペースフォルダごとに違うので、処理を動かす時に`layers/vscode/workspace.ts`の`inFolder`でそのフォルダの層を渡す。

- コマンドは、ID、引数のSchema、処理のEffectを1組にした定義で登録する。`vscode.commands.registerCommand`に渡す関数は、引数をSchemaでdecodeしてから処理のEffectを実行する
- 処理が型付きのエラーで失敗したら、エラーの種類に応じた翻訳済みの文言を通知する。想定外の欠陥で失敗したら、詳細をログに残し、一般的な文言を通知する
- ログはEffectの`Logger`を、VS Codeの`LogOutputChannel`へ流す
- 時刻はEffectの`Clock`から取る。結合テストでは`TestClock`で固定できる

## 型と設計の原則

次の5つの原則を、文章ではなく型とlintで守らせる。

| 原則                                                                | 守らせるもの                                                                                                                                                                                  |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 検証せず、解析する(Parse, don't validate)                           | `JSON.parse`は`core/json-reader.ts`の外で使えない。`src`では`as`で型を決め付けられない(oxlintの`no-restricted-properties`と`consistent-type-assertions`)                                      |
| 不正な状態を表せない型にする(Make illegal states unrepresentable)   | 判別共用体の型と、tsconfigの`exactOptionalPropertyTypes`と`noUncheckedIndexedAccess`                                                                                                          |
| 誤りは値で返す(Errors as values)                                    | `core`と`services`で`throw`と`try`を使えない(`errors-as-values`)。型付きのエラーを握りつぶすEffectの関数を使えない(oxlintの`no-restricted-properties`)                                        |
| 純粋な中核と、外とやりとりする殻(Functional core, imperative shell) | `core`は`effect`から`Array`、`Order`、`Option`、`Predicate`、`Result`だけを読める(oxlintの`no-restricted-imports`)。`vscode`とNode.jsの組み込みモジュールに依存できない(fallowの`boundaries`) |
| 作り方を限った関数で値を作る(Smart constructor)                     | 道具では止めていない。判別共用体で足りない制約がある値にだけ使う                                                                                                                              |

当てはめた場所は次のとおり。

- 外から入る値: 設定値、コマンドの引数、スナップショットのURIは、EffectのSchemaでdecodeする。結果ファイルと作業状態のJSONは、`core/json-reader.ts`の読み取り関数で読む。`core`を`Schema`に依存させずに保つためと、誤りの場所をJSONのパス(`runs[0].results[3].ruleIndex`)で日本語の理由と一緒に返し、エージェントが一度で直せるようにするためである
- 判別共用体: `ReviewRun`と`Manifest`は`kind`で、`DiffPair`は`status`で分かれる。保存形式は文書の形のまま変えず、読む時に共用体へ解析し、型で表せない組み合わせ(`added`なのに変更前のファイルがあるなど)は誤りとして返す
- 誤りの値: `core`は`Result`を返し、`services`は`Effect.fromResult`で受けて型付きのエラーに移す。複数の誤りを一度に返したい所(指摘ファイルの各指摘)では、誤りを集めてから返す。外の関数が投げる例外は`Result.try`で包む
- 中核と殻: `begin`は`services/begin-run.ts`が対象の有無を確かめ、観点を写す。`check`と`finish`は`services/finish-run.ts`にあり、どちらも`services/inspect-run.ts`の同じ検査を通る。検査では、`core/findings.ts`が指摘ファイルを、`core/diff-spec.ts`が変更の一覧を、`core/patch.ts`が差分を読み、`core/assemble.ts`がスナップショットの割り振りと結果のまとめを決める
- 作り方を限った関数: `core/review-run.ts`の`diffPair`

## 機能の組み立て

| 部分           | 置き場所                                                                                | 役割                                                                                                                                                                                     |
| -------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 保存形式       | `core/review-run.ts`、`core/parse-run.ts`                                               | `ReviewRun`と結果ファイルの相互変換と検証                                                                                                                                                |
| 作業状態       | `core/manifest.ts`、`core/findings.ts`、`core/assemble.ts`                              | レビュー中の割り振りと、サブエージェントの指摘の検証とまとめ                                                                                                                             |
| 始める・終える | `services/begin-run.ts`、`services/finish-run.ts`                                       | スキルの書き出しスクリプトの`begin`、`check`、`finish`                                                                                                                                   |
| 履歴を読む     | `services/history.ts`                                                                   | 実行の一覧と削除。読めない実行は一覧に「開けない実行」として載せる                                                                                                                       |
| Review Board   | `core/review-board.ts`、`services/review-board.ts`                                      | スキルの書き出しスクリプトの`review-board`。指摘をレビュー依頼に投稿                                                                                                                     |
| 対応の記録     | `core/replies.ts`、`core/finding-table.ts`、`core/anchor.ts`、`services/result-file.ts` | スクリプトの`findings`、`reply`、`table`、拡張機能の返信と取り込み、HTMLのビューアーの返信と表のコピー、対応スキル。返信と状態を足し、指摘の一覧を表にし、今のファイルとの対応を判定する |
| ファイル       | `services/ports.ts`の`FileStore`                                                        | 拡張機能は`vscode.workspace.fs`、スクリプトはNode.jsの`fs`で実装する                                                                                                                     |
| 表示の変換     | `core/run-view.ts`、`core/run-overview.ts`                                              | 実行から、ファイルの一覧、件数、対象の名前、指摘の位置、概要を作る                                                                                                                       |
| ビューアー     | `layers/vscode/viewer`、`entrypoints/extension/finding-commands.ts`                     | 履歴ツリー、読み取り専用の文書、コメント、差分ビュー、返信と状態のコマンド                                                                                                               |

### スキルと書き出しスクリプト

- レビュー中の作業状態(観点ファイルのコピー、指摘ファイル、差分、変更の一覧、取り出したリビジョン)は、`begin`がOSの一時フォルダに作る作業フォルダに置き、`finish`が成功したら消す。ワークスペースには結果ファイルだけが残る
- サブエージェントにSARIFを直接書かせると間違えやすいので、観点ごとのJSON Linesのファイル(`findings/<観点>.jsonl`)に1行1件で指摘を書かせ、`finish`が1行ずつ同じ形で検証してSARIFにまとめる。誤りは行番号で示し、壊れた行があっても他の行は読む。観点ごとに別のファイルなので、並列のサブエージェントが同じファイルに書くことは無い
- サブエージェントは、レビューの対象の外のファイルも読み、指摘を付けられる。対象は何を中心に見てほしいかを表すだけで、読める範囲を限らない。そのため`begin`はスナップショットを取らず、`finish`が指摘の付いたファイルだけを読んで取る。レビュー中に作業ツリーを編集すると指摘の位置がずれるので、レビューの間は編集しない
- 差分のレビューでは、何と何を比べるか、比べる状態をどう取り出すか、どのファイルが変わったかを、エージェントがGitやSVNで決める。スクリプトは差分を計算しない。道具が作った差分(`diff.patch`)と、道具の判定を書いた変更の一覧(`changes.json`)を検証する。名前の変更やコピーは、道具の判定どおりに扱う
- 差分のレビューの指摘は、変更後の状態のファイルの、差分で追加か変更をした行(変更された行)にだけ付ける。問題が変更されていない行や他のファイルにある時は、原因になった変更された行に付け、問題の場所を文に書く。PRに投稿する指摘と結果ファイルの指摘を同じものにするためである。reviewdogの既定の絞り込み(`-filter-mode=added`)も、追加か変更をした行に付いた指摘だけを残す
- 変更された行は、`diff.patch`をunified diffとして読んで求める。GitとSVNの差分は、どちらもハンクの見出し(`@@ -a,b +c,d @@`)と`+`、`-`、空白で始まる行の形が同じなので、1つの読み方で済む。パスは状態のフォルダからの相対パスで書かせ(Gitは`--no-prefix`、SVNは`--git`無しの`svn diff`)、`+++`の行から読む。ハンクの外の行(`diff --git`、`Index:`、プロパティの変更、バイナリの知らせ)は読み飛ばす。削除だけの変更には変更された行が無いので、指摘を付けられない
- サブエージェントは、指摘ファイルを書き終えたら`check`で自分の指摘を検査し、誤りをその場で直す。`finish`だけで検査すると、全てのサブエージェントが終わってから戻すことになるためである。`check`と`finish`は同じ関数で検査する
- 差分のレビューの変更前は、GitのコミットかSVNのリビジョンである。`changes.json`には変更前をリビジョン(`repositoryUri`、`revisionId`)で書き、取り出す先のフォルダは`begin`が決める。SARIF 2.1.0の`artifact.roles`の`added`、`modified`、`renamed`、`unmodified`は、基準の時点(baseline time)からの変化を表す(3.24.6)ので、基準をリビジョンとして持つ。変更後は、コミットかリビジョンなら変更前と同じ形で書き、作業ツリーならそのフォルダを書く
- 結果のパスはどれもワークスペースの中を指す相対パスで扱い、結果に手元の絶対パスを残さない。レビューの対象、作業ツリーの状態のフォルダ、指摘の付くファイルは、ワークスペースの外を指せない。外のファイルを扱うと、スナップショットの置き場所に特別な決まりが要るためである。取り出したリビジョンは作業フォルダにあり、結果には場所を書かない。スクリプトが書き込むのは、作業フォルダと履歴フォルダの中だけである
- 観点の題と説明は、観点ファイルのYAMLのフロントマターに人が書き、`begin`が検証する。GitHubのcode scanningはSARIFの`rules[]`に`shortDescription`、`fullDescription`、`help.text`を求め、説明は1024文字までである。説明をエージェントに作らせると実行ごとに変わるので、観点ファイルに固定する。説明の項目をフロントマターに揃えるので、本文は`help.markdown`の文書として自由に書ける。`rules[]`の観点は、識別子の`id`と人が読む題の`shortDescription`で表す。Sarif.MultitoolのSARIF1001は、`id`と同じ値の`name`を省くよう求める
- `driver.fullName`は道具の名前とバージョンにする(§3.19.9)。Azure DevOpsのAdvanced Securityがこの項目を求める
- `begin`と`finish`は誤りを全部挙げて失敗する。エージェントが一度で直せるようにするためである
- スクリプトは拡張機能と同じ`core`と`services`を使う。形式の実装を1つにして、拡張機能とスキルが食い違わないようにする
- スクリプトは依存パッケージ無しで動くように、rolldownで1ファイルにまとめる。エージェントが中身を確かめられるように、縮めない
- `SKILL.md`は特定のモデルやエージェント製品に依存しない書き方にする。サブエージェントを起動できない環境では、1観点ずつ順にレビューする
- `disable-model-invocation: true`にして、`/swarm-review`で頼まれた時だけ動かす。観点の数だけサブエージェントを動かすので、エージェントが自動で読み込むと重い

### GitHub Actionsのアクション

- リポジトリの最上位の`action.yml`は、プルリクエストの変更をスキルでレビューし、reviewdogで変更された行にレビューコメントとして投稿する複合アクションである。他のリポジトリがワークフローの1ステップとして呼ぶ。再利用ワークフローにせず複合アクションにしたのは、トリガー、権限、`actions/checkout`を呼ぶ側のワークフローに残し、アクションはその後の手順だけをまとめるためである。アクション自身のファイルは`github.action_path`で参照でき、Marketplaceにも出せる。reviewdogも、他の道具との連携を複合アクションで配っている
- スキルの書き出しスクリプトは生成物でGitに入れないので、アクションのフォルダで`pnpm install --frozen-lockfile`と`pnpm build`を実行して作る。pnpmはcorepackで動かす。`pnpm/action-setup`の`package_json_file`はワークスペースからの相対パスとして読まれ、アクションのフォルダを指せないため
- Copilot CLIを非対話モード(`-p`)で動かす。このモードでは、プロンプトの`/swarm-review`がスキルの呼び出しとして展開されない(Actionsで確かめた)。そのため、プロンプトで`SKILL.md`の絶対パスを渡し、`--add-dir`でスキルのフォルダを読めるようにする。スキルのフォルダを読めない時、エージェントが結果ファイルを手で作った実行があったので、プロンプトで手で作らずに止まるよう伝え、実行の後に結果ファイルがちょうど1つ増えたことを確かめる
- プロンプトで、taskツールでサブエージェントを起動できることを伝える。伝えないと、サブエージェントを使わずに1観点ずつ自分でレビューした実行があった。`SKILL.md`は特定のエージェント製品に依存しない書き方のままにし、製品ごとの事情はアクションのプロンプトに書く
- 利用者に質問できないので`--no-ask-user`を付け、ツールは確認なしで使わせる(`--allow-all-tools`)。`git push`だけは拒否する。エージェントが読むのはプルリクエストの中身なので、フォークからのプルリクエストを`pull_request_target`で読ませない
- `actions/checkout`はプルリクエストの先頭のコミットを取り出す。既定のマージコミットでは、変更後のファイルの行番号がプルリクエストの差分と合わない。差分は、マージ先とHEADの分岐点(`git merge-base`)からHEADまでで、GitHubのプルリクエストの差分と同じ三点の差分である
- Copilot CLIは既定で`GITHUB_TOKEN`に`copilot-requests: write`を付けて使う。シークレットが要らず、利用分は個人のリポジトリならその人のプランに、Organizationならポリシーを有効にしたOrganizationに請求される。請求先を変える時は、権限「Copilot Requests」を付けたトークンを`copilot-token`に渡す
- Copilot CLIとreviewdogのバージョンは入力の既定で固定する。npmの依存と同じく、公開から7日以上経ったバージョンにする。グローバルに入れる`@github/copilot`はDependabotの更新の対象にならないので、手で上げる
- 結果ファイルと、Copilot CLIのセッションの記録(`--share`)を成果物に残す。レビューが失敗した時も、セッションの記録で何が起きたかを確かめられる

### Review Boardへの投稿

- SVNで開発する人も、GitHubのプルリクエストと同じ形で指摘を受け取れるようにする。Review BoardはSVNを扱え、MITライセンスで商用でも無料である。サーバーは利用者の所にあるものを使い、このリポジトリでは用意しない。reviewdogはReview Boardに投稿できないので、書き出しスクリプトの`review-board`で、Review BoardのWeb APIを直に呼ぶ
- GitHubと同じく、変更された行の指摘だけをその行に付ける。差分のレビューの指摘は、`finish`の検査で変更された行にだけ付いているので、そのまま付ける
- 投稿先は、レビュー依頼の最新の差分のリビジョンである。結果ファイルのパスは、ファイルの差分の`dest_file`から、差分の`basedir`(SVNならリポジトリの中の`/trunk`のような場所、Gitなら空)を除いたものと突き合わせる
- 差分のコメントの`first_line`は、ファイルの行番号ではなく、Review Boardの差分ビューアーの行の番号である。RBToolsの`rbt add-diff-comment`も、この番号を受け取ってそのまま送る。そこで、ファイルの差分を`application/vnd.reviewboard.org.diff.data+json`で読み、変更後のファイルの行番号から差分ビューアーの行の番号に直す。範囲の指摘は、最初の行から最後の行までの差分ビューアーの行の数を`num_lines`にする。間に削除された行があれば、その行も数に入る
- 差分ビューアーの行の内容(HTMLの文字参照を戻したもの)を、結果ファイルのスナップショットの行と比べ、1行でも違えば投稿しない。レビューしたのと違う差分でレビュー依頼を作った時に、指摘が別の行に付かないようにするためである
- 全ての指摘を差分ビューアーの行に直せた時だけ投稿する。一部だけ投稿すると、直してもう一度実行した時に、同じ指摘が二重に付くためである
- Review Boardのレビューの下書きは、ユーザーごとにレビュー依頼に1つで、`POST reviews/`は既にある下書きを使う。人が書きかけの下書きに指摘を混ぜないよう、APIトークンのユーザーの下書きがあれば投稿しない。コメントを付ける途中で失敗したら、作った下書きを消す
- コメントは書式の無い文(`text_type`が`plain`)で、指摘の文の後に観点の題を付ける。`error`と`warning`は課題(issue)を開き、`note`は開かない
- 認証は、ユーザーのAPIトークンを`Authorization: token`で送る。トークンは環境変数`REVIEWBOARD_API_TOKEN`から、Effectの`Config`で読む。Review Board 8のService Accountsは、Review Boardの拡張機能が持つアカウントの仕組みなので使わない
- 拡張機能は外と通信しない。通信するのはスクリプトの`review-board`だけで、HTTPは`layers/node/review-board.ts`にまとめる。`services/review-board.ts`は`ReviewBoardApi`のポートを通して呼び、テストではインメモリの実装に差し替える

### ビューアー

- 実行から表示する値を作る処理(指摘の付いたファイルの一覧と件数、対象の名前、変更の組の両側、指摘の行と文字の位置、実行の概要)は、VS Codeに依存しない`core/run-view.ts`と`core/run-overview.ts`に置く。`layers/vscode/viewer`は、その値をVS CodeのAPIに渡すだけにする。指摘の位置は、スナップショットの文字列を`\r\n`、`\r`、`\n`で行に分けて求める。VS Codeの文書と同じ分け方である
- コマンドパレットを使わなくても、全ての操作ができるようにする。操作はすべて画面のボタンと右クリックのメニューに置き、値を変えるものは設定画面に置く。履歴ビューのタイトルの歯車のボタンで、この拡張の設定だけを絞り込んで開く。拡張のコマンドは、画面のボタンから呼ぶためだけに登録し、コマンドパレットには出さない。キーボードショートカットも割り当てない。`scripts/command-palette.test.ts`で確かめる
- スナップショットは、結果ファイルの`artifacts[].contents.text`に入っている。専用のURIスキーム(`swarm-review:`)の読み取り専用の`FileSystemProvider`が、解析済みの実行から中身を返す。文書を開くたびに結果ファイルを読み直さない(エディタの再起動でタブだけが先に復元された時は、その結果ファイルを1回読んでキャッシュに入れる)。URIは`swarm-review://<結果ファイルのURIを16進数にしたもの>/<files|before|after>/<元のファイルのパス>`である。履歴フォルダの外やワークスペースの外にある結果ファイルを開いた時も同じ形で扱え、タブとパンくずには元のファイルのパスが出る。変更の組で片側が無いファイル(追加や削除)は、無い側を空の文書にする。この文書は編集できない。`finish`が指摘の付いたファイルをUTF-8として読んで入れる
- 履歴ツリーには、実行と、その実行で指摘の付いたファイルを並べる。ファイルには指摘の件数を出し、選ぶとレビュー時点のコードを開く。個々の指摘はツリーに並べず、開いた文書のComments APIのスレッドとして、エディタとコメントパネルに出す
- フォルダを1つだけ持つフォルダは、その先と1行にまとめる(`src/app`)。VS Codeのエクスプローラーの既定(`explorer.compactFolders`)と同じである。まとめるのは`core/file-tree.ts`の`buildTree`で、HTMLのビューアーの一覧も同じ形になる
- 結果ファイル(`*.swarm-review.sarif`)には読み取り専用のカスタムエディタ(`CustomReadonlyEditorProvider`、`viewType`は`swarmReview.overview`、`priority`は`default`)を登録する。エクスプローラーなどからどの場所の結果ファイルを開いても、履歴ツリーで実行の行を選んでも、JSONではなく同じカスタムエディタで実行の概要をエディタの領域に開く。複合拡張子`.swarm-review.sarif`にすることで、標準のSARIF 2.1.0の道具との互換とテキストエディタで開き直した時のJSONの色付けを保ちながら、他の道具の`.sarif`や他のSARIF拡張機能と競合しないようにした。生のJSONを見たい時は「エディターを再度開く」からテキストエディタに切り替えられる
- 概要には、対象(フォルダのレビューは対象のパス、差分のレビューは比べた2つの状態)、状態、開始と終了の時刻と所要時間、道具、結果ファイル、重大度ごとの指摘の数、レビューしたファイルと指摘の件数(差分のレビューは変更の種類も。指摘の無いファイルは「指摘なし」)、レビューしたファイルの外で指摘の付いたファイル、観点ごとの指摘の数と終えたかを出す。読み込めなかった結果ファイルは、読み込めなかった理由を出す。ツリーの行にツールチップを付けない。マウスを置いた時にしか見えない情報は、マウスを使わない人やタッチの画面では見られないためである
- 指摘が無かったファイルを利用者が見分けられるように、書き手はレビューしたファイル(パスのレビューは対象のフォルダの中のファイル、差分のレビューは変更の一覧の全て)を、中身の無い`artifacts`の要素として結果ファイルに書く。中身は指摘の付いたファイルにだけ入れるので、ファイルの数が多くても結果ファイルはパスの分しか大きくならない
- 概要は`core/run-overview.ts`で作った値を、`layers/vscode/viewer/run-overview.ts`でVS CodeのテーマのCSS変数(`--vscode-*`)を使ったHTMLにし、検索ウィジェット(`enableFindWidget: true`)を有効にしたカスタムエディタのWebviewに出す。開いている結果ファイルを`FileSystemWatcher`で見張り、返信などで中身が変わったら概要を描き直す。概要のファイルの名前をクリックすると、WebviewからのメッセージをSchemaで検証して履歴ツリーと同じ関数でスナップショット(差分のレビューで変更の組にあるファイルは差分ビュー)を最初の指摘の行で開く
- 指摘はComments APIのスレッドで表示し、返信の欄を付ける(`canReply = true`)。各欄にはComments APIの意味どおりの値を入れる。コメントの書き手(`author.name`)は指摘を書いた道具の名前(結果ファイルの`tool.driver.name`)、スレッドの`label`はスレッドの主題である観点の`shortDescription`、コメントの`label`は指摘のレベルと状態(「警告 · オープン」)、本文は指摘の文、`timestamp`はレビューを終えた時刻(結果ファイルの`invocations[0].endTimeUtc`)にする。GitHubで、Copilotのレビューのコメントの書き手が観点ではなく「Copilot」になるのと同じ考え方である。コメントパネルは書き手と本文を出し、スレッドの`label`を出さないので、パネルの行には観点名が出ない。パネルに出すために観点名を別の欄へ入れることはしない。コメントの日時を終えた時刻にするのは、コメントの日時は書いた時刻で、道具の指摘はレビューを終えた時に結果ファイルとして出るためである。SARIFの`result.provenance.firstDetectionTimeUtc`は、実行をまたいで同じ指摘を突き合わせる時に書く項目で、今は書かない。Sarif.Multitoolの突き合わせも、`provenance`の無い指摘を見つけた時刻を`invocations[0].endTimeUtc`(無ければ`startTimeUtc`)とする。スレッドは文書を開いた時に作り、閉じた時に消す。開いていない実行の指摘がコメントパネルに並ばないようにするため。範囲の端を見せるために、装飾も付ける
- 古い指摘: 文書を開いた時と、ワークスペースのファイルが変わった時(`FileSystemWatcher`で見張り、300ミリ秒まとめる)に、結果ファイルがワークスペースフォルダの中にあれば`services/result-file.ts`の`currentFiles`がワークスペースの今のファイルを読み、`core/anchor.ts`がスナップショットと行ごとに比べる(`diffArrays`)。指摘の範囲の行が全て変わらずに残っていれば今の行に対応づけ、1行でも変わったか消えていれば`outdated`、ファイルが無ければ`deleted`とする。判定は結果ファイルに保存しない。今のファイルとスナップショットがあれば誰でも同じ判定を出せ、保存するとファイルを変えるたびに結果ファイルを書き換えることになるためである。古い指摘は、スレッドの`label`に「古い指摘」を足して示す。GitHubのPRで、行が変わったスレッドに「Outdated」と出るのと同じ考え方である。`contextValue`は状態と`inWorkspace`を空白で区切って並べ、メニューの`when`は正規表現で見る。`inWorkspace`のスレッドには、見出しに「今のファイルで開く」を出す。同じ判定はスクリプトの`findings`の`anchor`にも出し、対応スキルは古い指摘を直さない
- 差分のレビューで変更の組にあるファイルは`vscode.diff`で開き、変更後の側の文書に指摘のスレッドを作る。組に無いファイルは1つの文書として開く
- 履歴の一覧は、ファイルの変化だけで読み直す。読み直しのボタンやコマンドは持たない。履歴ルートの直下の`.swarm-review.sarif`のファイルが増えた、変わった、消えた時と、履歴ルートそのものができた、消えた時に、0.3秒待ってから読み直す。書き手は`.swarm-review.sarif.tmp`に書いてから名前を変えるので、書きかけの結果は一覧に出ない。実行の削除、指摘への返信と状態の変更、返信の取り込みも、それで起きる結果ファイルの変化で読み直す
- 見張りは`createFileSystemWatcher`で、ワークスペースフォルダを基点に`{<履歴ルート>,<履歴ルート>/*.swarm-review.sarif}`の1つにする。パターンに`/`があるので再帰の見張りになり、VS Codeの既定のワークスペースの見張りに相乗りする。履歴ルートを基点に再帰しない見張りを置くと、Windowsでは履歴ルートのフォルダに見張りの`fs.watch`が開いたままになり、フォルダごと消すと`EBUSY`で失敗するか、消えきらないまま一覧が読み直されない(WindowsのCIのE2Eで確かめた)。再帰の見張りには利用者の`files.watcherExclude`が効くので、履歴ルートを除外していると一覧は自動で変わらない
- マルチルートのワークスペースでは、フォルダごとに履歴を読み、見張る。ツリーは、フォルダが2つ以上ある時だけフォルダの節を挟む。読み直しには世代の番号を付け、古い読み込みの結果で新しい結果を上書きしない
- 実行の削除は、確認してからごみ箱へ移す。ごみ箱が使えない環境(リモートなど)では、もう一度確認してから完全に消す。履歴フォルダの直下の`.swarm-review.sarif`のファイル以外は消さない

### HTMLのビューアー

結果ファイルを、VS Codeを使わずにブラウザーで見るための、1つのHTMLファイル(`dist/swarm-review-viewer.html`)。静的なホスティングに置いて配る。

- 結果ファイルの中身から表示する値を作る処理は、拡張機能のビューアーと同じ`core/run-view.ts`、`core/run-overview.ts`、`core/parse-run.ts`を使う。`layers/web/viewer`は、その値をHTMLにするだけにする
- 返信と状態の変更は、拡張機能やスクリプトと同じ`core/replies.ts`の`addReply`で、ページの中のレビュー結果の文字列に足す。返信の時刻はコマンドの中で`DateTime.now`から取り、モデルの更新は時刻を受け取ってから行う。状態を変えるボタンは、名前が空の間は押せない。返信と「予定なしとしてクローズ」は、文が空の間は押せない。ページの中で足した返信はレビュー結果をコピーするまで持ち出されないので、コピーするまで、そのことを知らせる一文を出す
- 古い指摘(今のファイルとの対応)は出さない。ブラウザーからは作業ツリーのファイルを読めないため
- 「表をコピー」は、スクリプトの`table`と同じ`core/finding-table.ts`の一覧を、タブ区切り(`toTsv`)にしてクリップボードに写す。Excelに貼った時に1つのセルに収まるよう、タブ、改行、二重引用符を含むセルだけを二重引用符で囲む。式として読まれる文字で始まるセルは、CSVと同じく先頭に`'`を付ける
- 画面はEffectの`effect/ui`で書く。貼り付ける前または読めなかった時と、読めた時を、モデルの判別共用体で表す
- レビュー結果は中身の貼り付けだけで読み込み、クリップボードへのコピーだけで持ち出す。ファイルの選択とダウンロードは持たない。HTMLの中のJavaScriptでファイルのダウンロードができない配り方もあるので、受け渡しをコピーと貼り付けの1つの方法にそろえるため。クリップボードへ書けなかった時は、中身を選んでコピーできる欄を出す
- 1つのファイルを開くと、レビュー時点のコードに行番号を付けて並べ、指摘の範囲に印を付け、指摘の終わりの行の下に指摘を出す。差分のレビューで変更の組にあるファイルは、変更前と変更後の行を差分の順に並べ、変更後の側に指摘を出す。行の差分は`diff`(jsdiff)で求める
- 文言は日本語と英語を用意し、ブラウザーの言語で選ぶ
- 型は`tsconfig.web.json`で検査する。DOMの型を使うので、拡張機能のコードとは別の設定にした

## 日時

結果ファイルなどの保存形式と、人に見せる文字を分ける。

- 保存形式の日時は、SARIFの決まり(§3.9)どおり、UTCのISO 8601(`2026-12-11T08:13:00.000Z`)で書く。スキルが作業状態のJSONやスクリプトの出力に書く日時も、エージェントが読むので同じ形にする
- 人に見せる日時(履歴ツリー、実行の概要、エディタのタブ、返信の日時、`table`のCSV、HTMLのビューアーの表のコピー)は、`core/local-time.ts`の`localTimeLabel`で、見る計算機の現地の時刻にして`2026-12-11 17:13`の形で出す。`T`と`Z`は付けない。RFC 3339は§5.6の注で、読みやすさのために`T`の代わりに空白を使うことを認めている。月と日の並びが地域で変わる書式(`12/11/2026`)は使わない。ExcelはCSVのこの形を日時として読む
- 指摘のコメントの日時は、Comments APIに`Date`を渡し、VS Codeが表示の形を決める
- 結果ファイルの名前(実行ID)は人がエクスプローラーなどで見るので、現地の開始時刻と16進4桁の乱数をハイフンでつないだ`20261211-171300-3fa9`の形(`YYYYMMDD-HHMMSS-<hex4>`)で書く。Windowsのファイル名にはコロンを使えず、空白はシェルで引用符が要るため、日付と時刻の数字を詰めてハイフン区切りにしている。名前の時刻にはタイムゾーンが無いので、履歴の並びは結果ファイルの中の開始時刻で決める
- テストは`vitest.config.ts`でタイムゾーンを`Asia/Tokyo`に固定し、UTCのまま見せる誤りを落とす

## 文言の翻訳

英語と日本語を用意する。

- package.jsonに書く文言は`package.nls.json`と`package.nls.ja.json`に置く
- 実行時の文言は`vscode.l10n.t`で翻訳し、`l10n/bundle.l10n.ja.json`に置く
- 拡張機能が利用者に見せる文言は、`core`と`services`に持たせない。何を伝えるかをタグ付きの値で返し、`layers/vscode`の実装が翻訳する
- 例外として、エージェントに向けた文言は`core`と`services`に日本語で持つ。結果ファイルと作業状態のJSONの検証理由と、スキルの書き出しスクリプトの誤りである。決まった規則から作る文で、エージェントが読んで直すためのものなので翻訳しない。拡張機能は、開けない実行の理由としてこの文をそのまま表示する

## ビルド

rolldownを直接呼ぶ`scripts/build.ts`で、拡張機能のバンドルと、スキルの書き出しスクリプトを作る。

- 拡張機能は`dist/extension.js`にESMで出力する。VS Code 1.100以降は、`"type": "module"`の拡張をESMとして読み込む
- スキルの書き出しスクリプトは、1回バンドルしたものを各スキルの`scripts/swarm-review.mjs`にESMで出力する。スキルのフォルダを1つだけ別の場所に置いても動くように、スキルどうしでスクリプトを共有しない。生成物なのでGitには入れない
- HTMLのビューアーは、`src/entrypoints/web/viewer.ts`をブラウザー向けにバンドルし、`src/entrypoints/web/viewer.html`の`<script>`の所に埋め込んで、`dist/swarm-review-viewer.html`に出力する。外のファイルを読まないので、このファイル1つを置けば動く
- `scripts/package.ts`が配布用の`.vsix`を作る。`scripts/check-vsix.ts`が、`.vsix`に`dist/extension.js`、各スキルのSKILL.mdと書き出しスクリプト、文言と説明書と`CHANGELOG.md`以外が入っていないことを検査する
- `.vsix`はすべてプレリリースとして作る。VS Codeは拡張機能のバージョンに`major.minor.patch`の形しか受け付けず、SemVerのプレリリースの印(`-beta.1`など)を使えない。公式の文書は、プレリリースのマイナーを奇数、安定版を偶数にすることを勧めている。そこで`package.json`の`version`には奇数のマイナーとパッチの0(今は`0.1.0`)だけを書き、パッチはmainの最初の親をたどったコミットの数にする。mainはスカッシュのマージだけなので、この数はmainのコミットごとに1つずつ増え、同じコミットからはいつも同じバージョンになる。バージョンは`vsce`の`version`と`updatePackageJson: false`で`.vsix`の中にだけ書き、`package.json`は書き換えない。CIがmainにコミットを書き戻す必要が無い
- `CHANGELOG.md`は[Keep a Changelog 2.0.0](https://keepachangelog.com/en/2.0.0/)の形で、利用者に関わる変更を書く。`.vsix`に入れると、VS Codeの拡張機能のページの「変更履歴」に出る。安定版をまだ出していないので、変更は全部Unreleasedの節に書く。プレリリースのたびに節を作ると、プレリリースはmainのコミットと同じ数だけあるので、コミットの一覧と変わらなくなる。`scripts/release/changelog.ts`が形を検査し、テストでこのリポジトリの`CHANGELOG.md`を確かめる
- `budgets.json`に、バンドルの大きさの上限を書く

最低のVS Codeは1.143とする。ESMの読み込みに1.100以降が要り、Node.js 24を同梱している必要がある。そのうえで、CIのLinuxのE2Eが使うnixpkgsのVSCodiumが1.143なので、実際に確かめているバージョンを最低のバージョンにした。`@types/vscode`は、1.143以下で公開されている最も新しい1.140に固定し、最低のバージョンより新しいAPIを型の段階で使えなくする。`@types/vscode`には1.143が公開されていない。

## テスト

| 種類         | 対象                                        | VS Code  | ツール                             |
| ------------ | ------------------------------------------- | -------- | ---------------------------------- |
| 単体テスト   | `core`の純関数                              | 使わない | Vitest                             |
| 結合テスト   | `services`の手順と`layers/test`の組み合わせ | Test層   | Vitestと`@effect/vitest`           |
| 法則のテスト | `core`の純関数の約束                        | 使わない | TanStack Oracles(Vitestの上で動く) |
| E2E          | ビルドした拡張を本物のVS Codeで動かす       | 本物     | Playwrightの`_electron`            |

単体テストと結合テストは、どちらも1つのプロセスで完結するので、`pnpm test`でまとめて実行する。テストファイルは対象の隣に`*.test.ts`として置く。E2Eは`pnpm test:e2e`で分けて実行する。

### TanStack Oracles

`@tanstack/oracles`の`oracleProperty`で、`core`の約束を法則として書き、生成した入力で本番の関数と独立した模型を比べる。対象は、位置の変換、SARIFの書き出しと読み込みの往復、スナップショットを残す規則、ファイルの階層である。

- `@tanstack/oracles`は2026-12-03に公開されたearly preview(0.0.1)で、APIが変わりうる。採用は利用者の判断である。pnpmの供給網対策で、公開から7日経った0.0.1に固定している
- 入力の生成器は、縮約の時に値から元を辿れるもの(`fc.record`と候補からの選択)で組む。`resolve`で、整合の取れた値(`ReviewRun`など)に組み立てる
- ドライバーは、本番の関数を`layers/test/oracles.ts`の`observeOutcome`で呼び、例外を投げたらその文を観察として記録する。例外で止まる変異も、法則の比較で見分けるため
- 各法則には、わざと間違えた答えを法則が拒むことを確かめる`calibrations`を付ける。`layers/test/oracles.ts`の`oracleProperty`が2つ目の引数として必須にし、`@tanstack/oracles`の`oracleProperty`を直接使うことはoxlintが禁じる
- `pnpm oracle:gaps`が、本番のコードを変異させ、法則が見分けられない変異(gap)を数える。mutatorと同じく指標で、gapがあっても失敗にしない。CIはgapの数をジョブの概要に書く。gapを減らす時は、変異した行を直すのではなく、見えていない法則を足す

### ミューテーションテスト

カバレッジは、コードが実行されたことしか示さない。実装を書き換えてもテストが落ちない箇所を見つけるために、`@mizchi/mutator`で`core`と`services`の実装を1か所ずつ書き換え、単体テストと結合テストが落ちるかを確かめる。

- 生き残りとスコアは指標として扱い、失敗にはしない。100%を強制すると、ミュータントを落とすためだけに実装をなぞるテストが増える。生き残りはPRのレビューで見て、テストを足すか、等価として記録するかを決める。Googleも、変更した行の生き残りをコードレビューに出し、レビュアーが求めた時だけ直させている([Practical Mutation Testing at Scale](https://arxiv.org/pdf/2102.11378))
- PRでも定期実行でも、検出できなかったミュータントを全部、場所、理由、書き換えの前後、キーの表にしてジョブの概要に書く。表は`scripts/mutation-summary`が、mutatorのJSONのレポート(`.mutator/report/mutation.json`)の`findings`から作る。mutatorがPRの差分に付ける注釈は一部しか表示されず、#60では37個のうち10個だった
- 全件の実行は時間がかかるので、毎回は動かさない。PRでは`--since`で変更した行と、変えたテストが届くコードだけを、マージの条件にしない別のジョブで動かす。全件は1日1回の定期実行で動かし、スコアを記録する。作者の[運用の勧め](https://zenn.dev/mizchi/articles/mutation-test-quality)に従う
- 差分の外でアサーションを弱めた変更は、差分の実行では見つからない。mutatorは、前に検出していたテストを消した場合だけを差分の実行でも確かめる。それ以外は、定期実行のスコアの低下で気付く
- `src/services/ports.ts`は対象から外す。サービスの識別子の文字列だけで、空にしても観測できない
- 等価ミュータントは、理由を付けて`mutator.accepted.json`に記録する
- 検出できなかったミュータントの見直し方は、`node_modules/@mizchi/mutator/skills/mutation-test-loop/SKILL.md`にある

### E2Eの決まり

- 操作は画面から行う。利用者と同じく、クリックと入力欄を使い、コマンドパレットは使わない
- Nixの`xvfb-run`の画面は標準で640×480なので、ウィンドウが狭く、Swarm Reviewのアイコンはアクティビティバーの「Additional Views」の中に入る。このメニューの項目は、描画から100ミリ秒はマウスのボタンを離す操作を受け付けない(VSCodium 1.143の実装で確認)。そのため、項目はボタンを押してから離すまでを空けてクリックする(`e2e/pages/workbench.ts`の`MENU_CLICK_DELAY_MS`)。空けないと、エディタが暇な時にはクリックが100ミリ秒以内に届き、ビューが開かない
- 合否は画面に出たもので決める。拡張が保存したファイルのように、利用者が後で開けば見られる結果は、直接読んでよい
- 準備は、起動前に書くファイルで行う。ユーザー設定は`settings.json`に、開くファイルは一時的なワークスペースに書く。テストは`settings`、`files`、`openFolder`のオプションで指定する
- 内部のデータで合否を決めたいテストは、E2Eではなく結合テストに書く
- 起動のたびに一時的なユーザーデータを作る。パスは短くする。macOSではソケットのパスが約103文字までのためである
- テストごとにVS Codeを起動するので、同じファイルのテストも並列に動かす(`fullyParallel`)。Playwrightはファイルの中のテストを既定では順に動かし、テストが1つのファイルにしか無いと、ワーカーを増やしても1つしか使わなかった。ワーカーの数はPlaywrightの既定(CPUの数の半分)にする
- `ELECTRON_RUN_AS_NODE`を外してから起動する。他のツールがこれを設定していると、VS CodeがNode.jsとして起動してしまう
- 他の拡張は無効にする
- ロケーターはroleとラベルで書き、VS Codeの画面の操作は`e2e/pages`にまとめる

VS Codeの実行ファイルは、環境変数`VSCODE_EXECUTABLE`があればそれを使い、無ければ`@vscode/test-electron`で最新の安定版をダウンロードする。

ダウンロードは、Playwrightの`globalSetup`(`e2e/global-setup.ts`)で一度だけ行い、パスを`VSCODE_EXECUTABLE`に入れてワーカーに渡す。ワーカーごとにダウンロードすると、同じ`.vscode-test`に同時に展開し、片方が書き込み中の`Code.exe`をもう片方が起動して、Windowsで起動に失敗した。

- Linuxでは、Nixの`e2e`シェルが`VSCODE_EXECUTABLE`にnixpkgsのVSCodiumを渡す。VSCodiumはVS Codeと同じソースから作られ、拡張機能のAPIも同じである。VS Code本体はunfreeで、nixpkgsのバイナリキャッシュに無く、ビルドの度にMicrosoftのサーバーから取得する必要があるので使わない。このバージョンは最低のバージョンでもある
- Windowsでは、最新の安定版をダウンロードする
- こうすると、CI全体で最低のバージョンと最新のバージョンの両方を確かめられる
- Playwrightは`_electron`でVS Codeを起動するだけで、ブラウザは使わない。そのためPlaywrightのブラウザのダウンロードは要らず、`@playwright/test`のバージョンをnixpkgsに合わせる必要もない

## 静的な検査

- oxlintで、型を使うルールも含めて検査する
- oxfmtで整形する
- fallowで、層の境界、禁止した呼び出し、未使用のコード、循環参照、重複を検査する
- rumdlでMarkdownを検査する
- oxlintの`no-restricted-properties`、`no-restricted-imports`、`no-restricted-globals`、`node/no-process-env`、`node/no-sync`、`typescript/consistent-type-assertions`で、「型と設計の原則」と、`AGENTS.md`の表にある決まりを守らせる。それぞれの理由は[lint-history.md](lint-history.md)にある
- 文書の例とCIの設定は、`scripts`のテストで実装と突き合わせる
- 自作のlintを6つ持つ
  - `ja-space`は、和文と英数字の間の半角空白を検出し、直す
  - `no-suppress`は、lintや型検査、ミューテーションテストを黙らせるコメントを禁止する
  - `no-comments`は、TypeScriptとJavaScriptのソースのコメントを全て禁止する
  - `pnpm-policy`は、供給網対策のpnpmの設定が消えたり緩められたりしていないかを検査する
  - `errors-as-values`は、`core`と`services`の`throw`と`try`を禁止する
  - `require-catch-binding`は、エラーを受けない`catch`を禁止する。受けたエラーを使わない`catch`は、oxlintの`no-unused-vars`が止める

## 開発環境

- Nixのflakeが、Node.js 24、pnpm 12、shellcheck、actionlintを固定する。E2E用の`e2e`シェルは、VS Codeとxvfbも加える。nixpkgsは安定版のチャンネルにし、7日以上前のrevに固定する
- `.envrc`に`use flake`を置く。direnvは補助で、無くても`nix develop`で同じ環境に入れる
- pnpmは、公開から7日以上経ったバージョンだけを入れる。依存のインストールスクリプトは、`allowBuilds`で許可したものだけを動かす
- 開発はLinuxかWSLの上で、Nixの開発環境で行う。開発の道具を入れる仕組みをNixとpnpmの2つに限るためである。Windowsの上で動くことは、CIの`check (Windows)`で確かめる
- lefthookで、pre-commitに変更したファイルの整形とlint、pre-pushに`pnpm check`を動かす。設定は`lefthook.yml`にある
- lefthookはnpmで入れ、バージョンを`package.json`で固定する。他のlintの道具と同じく、pnpmの供給網対策とDependabotの更新が効く。インストールスクリプトは動かさず(`allowBuilds`で`false`)、`pnpm install`の`prepare`が`lefthook install`を実行する

## CI

- LinuxとWindowsで、lint、型検査、テスト、ビルド、E2Eを動かす。有名な拡張の多くがこの2つを使っている。WindowsではNixが動かないので、`pnpm/setup`でpnpmの単体の実行ファイルを入れ、そのpnpmでNode.jsを入れる。バージョンは`.node-version`と`package.json`の`packageManager`から読む。`pnpm/action-setup`と`actions/setup-node`の組み合わせは使わない。npmでpnpmを入れてから目的のバージョンに入れ替えるので、Windowsで20〜30秒かかっていた。`engines.node`は`^24.22.3`の範囲にする。完全に固定すると、Node.jsを自前で用意するDependabotがインストールで止まるため。Linuxでは`scripts/check-env.ts`が、Nixの入れたNode.jsとpnpmがこの2つと一致することを検査する。こうして、バージョンを書く場所を`flake.lock`、`.node-version`、`package.json`に限り、食い違えばCIで落とす
- PRでは、Linuxで変更した行のミューテーションテストを動かし、結果をジョブの概要に書く。失敗にしない指標なので、マージの条件にしない別のジョブにし、検査とE2Eの結果を待たせない。mutatorの設定の誤りや時間切れでジョブが失敗しても、マージは止まらない。PRにはジョブの失敗の印が出る。ランナーのCPUの数だけ並列に動かす。mutatorの既定は半分である
- 変異テストの結果(`.mutator`)はActionsのキャッシュに残す。mutatorは、コードと届くテストが変わっていないミュータントの判定を使い回す。PRでは、同じPRの前回の実行の結果か、無ければ`mutation.yml`がmainで残した全件の結果から始める。全件のミューテーションテストとTanStack Oraclesのgapは、時間がかかるので`mutation.yml`で1日1回動かす
- Nixのパッケージはcache.nixos.orgから取り、Actionsのキャッシュには置かない。開発環境はnixpkgsのパッケージを並べるだけで、自前でビルドする物が無い。以前使っていた`magic-nix-cache-action`は、ストアのパスを1つずつActionsのキャッシュに上げる。2026年1月からのActionsのキャッシュの上限(リポジトリごとに1分200件)に当たり、後始末に最大12分かかったうえ、同じリポジトリの他のキャッシュも429で読めなくなっていた
- CIは、手元の`pnpm check`がまとめて動かす検査を、1つずつのステップに分けて動かす。どの検査で落ちたかが一覧で分かる。`scripts/ci-steps.test.ts`が、`pnpm check`の検査がLinuxとWindowsのジョブに全部あることを確かめる
- CodeQLと、プルリクエストで増える依存関係のレビューを動かす。既に入っている依存の`pnpm audit`は、週1回の定期実行で動かす。プルリクエストで動かすと、修正版の無い勧告が出たときに無関係な変更まで落ちる
- Actionsは、タグではなくコミットのハッシュで固定する。リポジトリの設定（`.github/settings/`）でもハッシュでの固定を必須にする
- 依存関係の更新はDependabotに任せる。npm、GitHub Actions、Nixのいずれも、公開から7日経つまで更新しない。Renovateは使わない。Dependabotは設定ファイルだけで動き、GitHubのアプリを入れる必要がないため
- Linuxの検査のジョブが`.vsix`を作り、`dist/swarm-review-viewer.html`と一緒にActionsの成果物に残す。`actions/upload-artifact`のv7からの`archive: false`で、1ファイルずつzipに包まずに上げる。実行の画面からそのままダウンロードして使える。この形では、成果物の名前がそれぞれのファイル名になる
- `release notes`のジョブが、`.vsix`のバージョンからタグ(`v`とバージョン)を決め、`scripts/release-notes.ts`でリリースノートを作る。リリースノートには、前のプレリリースのタグの`CHANGELOG.md`と比べて新しく増えたUnreleasedの項目を載せる。このジョブはプルリクエストでも動かし、マージした時に出るリリースノートをジョブの概要に書く。プルリクエストのHEADはmainにマージしたコミットなので、マージした時と同じバージョンになる。mainで初めて動くジョブにすると、依存関係の入れ忘れのような誤りがマージの後まで分からない。#65 では、このジョブを分けていなかったので、マージの後で`effect`が見つからずに失敗した
- mainへのpushでは、全部の検査を通った後で、`prerelease`のジョブが`check (Linux)`の作った`.vsix`と`swarm-review-viewer.html`をそのまま添付して、GitHubのReleasesにプレリリースを出す。検査したものと出すものが同じになるよう、作り直さない。タグはmainのそのコミットに付け、リリースノートには`release notes`のジョブが作ったものと、GitHubが作るプルリクエストの一覧を載せる。このジョブだけが書き込みの権限を持つので、リポジトリをチェックアウトせず、リポジトリのコードを動かさない。同じタグがあれば何もしないので、ジョブを再実行しても二重に出ない。mainの実行はコミットごとに別のconcurrencyのグループにし、続けてマージしても前の実行を止めない。Marketplaceには公開しない。安定版を出す仕組みはまだ無い
- 添付ファイルのSHA-256は書き出さない。GitHubのReleasesが、添付したファイルごとにSHA-256を出す

## 採用しなかったもの

- Biome。型を使うlintが、TypeScript本体ではなく独自の型推論で動くため
- `node --test`。Effectの層やTestClockを扱う仕組みが無いため
- `@vscode/test-cli`とMocha。E2EはPlaywrightに一本化した
- `gh actions-lock`。ハッシュでの固定とDependabotで足りるため
- tsdown。型定義の生成など、ライブラリ向けの機能が中心のため
- 保存の入れ物としてのzipとSQLite。どちらも中身をテキストエディタで確かめられず、SQLiteはスキル側にsqlite3かPythonが要る。今要る操作(一覧と1回分を開く)は、1回1つの結果ファイルで足りる
- 指摘の形式としてのReviewdog Diagnostic Format。2020年から提案の段階のままで、作者もSARIFを標準の候補に挙げている
- MicrosoftのSARIF Viewer拡張。今のファイルに波線を出す作りで、編集で位置がずれる問題を解決しない。履歴、スナップショット、差分の前後の表示も無い
