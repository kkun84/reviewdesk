# 作りの理由

コード、設定、テストから読み取れず、知らないと誤って直しそうな理由だけを書きます。決まりそのものはlintとテストにあり、設定の理由は設定の隣にあります。検査で止められるようになった項目と、理由が成り立たなくなった項目は、同じ変更で消します。

## 結果ファイルの形

- `src/core/review-run.ts`: SARIFに置き場のある情報は標準の項目に書き、置き場の無い物だけを`properties.reviewRun`に書く。reviewdogやSARIF Viewerは標準の項目しか読まないので、独自の項目に入れた情報は他のツールで消える
- `src/core/review-run.ts`: 差分の変更前のリビジョンは、`versionControlProvenance`ではなく`properties.reviewRun.baseRevision`に書く。`versionControlProvenance`はレビューしたファイルのリビジョンを表すので、変更前も並べると、他のツールにはレビューの対象に見える
- `src/core/front-matter.ts`、`src/core/findings.ts`: 観点の題と説明は、GitHubのcode scanningの上限に合わせて1024文字までにする。観点ファイルから取った文は切り、指摘ファイルの`criterion.title`は誤りとして断る
- `src/core/review-run.ts`: `help.text`は、GitHubのcode scanningに渡すためにある。名前と版をつないだ`fullName`は、Azure DevOpsのAdvanced Securityが求める。idと同じ値の`name`は、SARIFの検査のSARIF1001に反するので書かない
- `src/core/review-run.ts`: 観点ファイルの本文は、`help.markdown`にコードブロックで入れる。SARIFのMarkdownにはHTMLを含められず、観点ファイルにはHTMLがあり得る
- `src/core/review-run.ts`: `%SRCROOT%`の実際の場所は`originalUriBaseIds`に書かない。場所は開く側が決めるもので、書くと、手元の絶対パスが受け渡すファイルに残る
- `src/core/fix.ts`: 修正案の範囲は、行の置き換えでは列を書かず、削除でだけ列を書く。SARIF Viewerで字下げが二重になるのと、reviewdogで日本語を含む末尾の行の削除が崩れるのは、相手側の読み方のせいである。こちらの形を合わせると、SARIFとして誤った範囲になる
- `src/core/replies.ts`: 予定なしにした指摘には、返信のほかに`suppressions`も書く。SARIF Viewerは抑制済みの指摘を既定で隠し、reviewdogは投稿しない。`underReview`は、SARIF Viewerは抑制済み、reviewdogは抑制なしと読むので使わない
- `src/core/replies.ts`: 返信は、予定なしにした理由と、誰がどう対応したかを残す記録で、会話の道具ではない。宛先、通知、未読は足さない
- `src/core/anchor.ts`: 古い指摘かどうかは、文書を開いた時とワークスペースのファイルが変わった時に、今のファイルから判定し、結果ファイルには書かない。書くと、コードを直すたびに結果ファイルが変わる
- `src/core/assemble.ts`: 前の実行の指摘と突き合わせる`baselineState`と`fingerprints`は書かない。AIの指摘は実行のたびに文が変わり、同じ指摘だと確かめる方法が無い
- `skills/reviewdesk-record/schemas/findings.schema.json`: 「人に判断してほしい」という分類や確信度は設けない。対応が要るかは重大度だけで決まるので、確信の無い点も、レビューする側が`warning`か`note`に決める

## スキルと書き出しスクリプト

- `skills/swarm-review/SKILL.md`: サブエージェントには結果ファイルを書かせず、観点ごとの小さな指摘ファイルを書かせて、スクリプトが1つにまとめる。SARIFは間違えやすく、同じファイルに並列で書くと互いに壊す
- `src/layers/node/run-commands.ts`: `validate`と`save`は、前の実行の記録を持たず、対象、差分、指摘ファイルを毎回、名前付きの引数で受け取る。始める、確かめる、終えるの順に動かす作りでは、作業状態のファイルと順番をエージェントが守る必要がある。位置引数は、並びを取り違えても気付けない
- `src/core/findings.ts`: 観点の説明は観点ファイルから取り、指摘ファイルには書かせない。観点ファイルを使わないレビューには観点名も付けさせない。自由に書かせると、同じ観点でも実行ごとに名前が変わり、観点ごとの集計が意味を持たない
- `scripts/skill-scripts.ts`: `reviewdesk-record`と`reviewdesk-respond`は、同じスクリプトをそれぞれのフォルダに持つ。スキルのフォルダを1つだけ別の場所に置いても動くようにするためなので、共有のフォルダにまとめない
- `src/core/diff-spec.ts`: 変更前と変更後に同じパスを書いた差分は、一覧の追加、削除、名前の変更とも組にする。素の`svn diff`は、追加と削除も両側に同じパスで書き、名前の変更では元のファイルの削除も書く
- `src/core/patch.ts`: 差分の行とファイルの行は、BOM、改行コード、`$Id$`のようなキーワードの中身の違いを無視して比べる。`svn diff`はキーワードを畳んで書くが、作業コピーと取り出したファイルでは展開されているので、そのまま比べると正しい差分を断る
- `src/core/line-match.ts`: 行の対応付けは、Node.js、Python、PowerShellで同じ結果にするため、外部の差分のパッケージも、見た目を整える工夫も使わない。打ち切りは、編集距離や行数ではなく歩数で数える。上限の100万歩は約10〜30ミリ秒で、画面を止めて計算するHTMLのビューアが、止まって見えない長さである

## 拡張機能

- `src/services/run-store.ts`、`src/services/changes.ts`: 拡張機能だけが使うが、`src/layers/vscode`へ移さない。並行した読み書きの順序を、エディタを起動せずにテストで確かめる
- `src/layers/vscode/viewer/history-tree.ts`: 履歴ツリーは、並びが変わらない限り、変わった行だけを渡して読み直し、実行の行のコマンドには`vscode.openWith`を直に指定する。VS Codeは、全体を読み直す間は行のメニューに引数を渡せず、拡張機能のコマンドの引数は行ごとに登録し直すので、その間のクリックが失敗する
- `src/layers/vscode/viewer/finding-comments.ts`: 開いた状態のスレッドを新しく作った時だけ、130ミリ秒待ってから文書を返す。VS Codeはスレッドの変更を100ミリ秒まとめて送るので、待たないと、返信ボタンが二重に出る
- `src/layers/vscode/viewer/finding-thread.ts`: コメントの書き手はツールの名前、日時はレビューの終了時刻のように、各欄にはComments APIの意味どおりの値を入れる。コメントパネルに観点名を出すために、書き手などの欄へ入れない
- `src/layers/vscode/viewer/document-threads.ts`: スレッドは、開いている文書の分だけ作る。全ての実行の分を作ると、古い実行の指摘がコメントパネルを埋める

## HTMLのビューア

- `src/layers/web/viewer/viewer-commands.ts`: File System Access APIを使わず、ファイルの選択、ドロップ、ダウンロードで読み書きする。オフラインで、どのブラウザでも同じに動かすためである。ブラウザは保存できたかを知らせないので、知らせの文は「ダウンロードを開始しました」にする
- `src/layers/web/viewer/viewer-commands.ts`: クリップボードへの書き込みは、コマンドの最初に、何も待たずに始める。ブラウザは、ボタンを押した操作の続きの間しか書き込みを許さないことがある
- `src/entrypoints/web/viewer.ts`: ページの言語は、`Viewer`の`head`ではなく、入口で`document.documentElement.lang`に入れる。effectの説明は`head`に置くよう勧めるが、言語は開いている間に変わらず、`HtmlHead.lang`を使うとビューアが約8KB大きくなる
- `src/layers/web/viewer/viewer-rerender.test.ts`、`src/layers/web/viewer/viewer-rebuild.test.ts`: `HtmlScene`は`h.lazy`の結果を手順の間で使い回さず、毎回作り直すので、古い表示が残る不具合を見逃す。入力や返信が画面に反映されることは、本番と同じく使い回す`HtmlPlay`で確かめる。余分に作り直していないことは画面に出ないので、`h.lazy`が返した要素が同じ参照かで確かめる

## テスト

- `vitest.config.ts`: `isolate`は`false`のままにする。`true`にすると、テストファイルごとにeffectを読み込み直し、その時間がテストの半分近くを占める。`pool`も既定の`forks`のままにする。`threads`では`TZ`の固定が効かず、時刻をUTCのまま見せる誤りを落とせない
- `src/layers/test/oracles.ts`: `@tanstack/oracles`は、APIが変わりうる早い段階の版だと承知の上で採用した。不安定なことだけを理由に、外したり別の道具に替えたりしない
- `playwright.config.ts`: CIのE2Eのワーカーは、Linuxは2、Windowsは1にする。2コアのWindowsでは、2つにしても全体の時間は縮まず、1件の時間が約2倍になった。待つ上限の30秒と90秒は、実測の最長の約3倍である。15秒では、不具合が無くても落ちた。長くしすぎると、全部のテストが最初の待ちで落ちる時に、CIのジョブの上限に先に当たり、失敗の記録が残らない
- `e2e/history.spec.ts`: E2Eの時間の大部分はVS Codeの起動と終了なので、起動前の準備が同じで互いの結果を壊さない確認は、1つの`test`に`test.step`で足す。準備が違う時と、前の操作で意味が変わる時は、起動を分ける。1つの`test`に全部をまとめると、片方のワーカーだけが長く動く
- `e2e/pages/workbench.ts`: VS Codeのメニューは、描画から100ミリ秒はマウスのボタンを離す操作を受け付けない。メニューの項目は、`MENU_CLICK_DELAY_MS`の分だけ、押してから離すまでを空けて押す

## 比べて採用しなかった道具

- Biome: 型を使うlintが、独自の型推論で動く
- `node --test`: Effectの層や`TestClock`を扱う仕組みが無い
- `@vscode/test-cli`とMocha: E2EはPlaywrightに一本化した
- tsdown: 型定義の生成など、ライブラリ向けの機能が中心である
- Renovate: アプリの導入が要る。Dependabotは設定ファイルだけで動く
- `gh actions-lock`: コミットのハッシュでの固定と、Dependabotの更新で足りる
