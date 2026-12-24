# Changelog

この拡張機能の利用者に関わる変更を書きます。書き方は[Keep a Changelog 2.0.0](https://keepachangelog.com/en/2.0.0/)に従います。変更の種類の見出しは英語のまま、項目を日本語で書きます。

安定版はまだリリースしていません。mainに変更が入るたびに、[GitHubのReleases](https://github.com/kkun84/reviewdesk/releases)にプレリリースを出し、`.vsix`と`reviewdesk-viewer.html`を添付します。プレリリースの変更はUnreleasedの節に書きます。

## [Unreleased]

### Added

- チャットで`/swarm-review`を送ると、レビュー観点のMarkdownファイル(観点ファイル)1件につきサブエージェントを1体起動し、同時に最大10体でソースコードをレビューする([9512cb7](https://github.com/kkun84/swarm-review/commit/9512cb7))
- 観点ファイルのフロントマターに、観点の題(`shortDescription`)と説明(`fullDescription`)と、詳しく説明したページ(`helpUri`)を書く([#37](https://github.com/kkun84/swarm-review/pull/37))
- ファイルやフォルダのほか、GitやSVNのブランチ、コミット、リビジョン、未コミットの変更の差分をレビューする([#18](https://github.com/kkun84/swarm-review/pull/18)、[#29](https://github.com/kkun84/swarm-review/pull/29))
- 差分のレビューでは、変更後の側の、変更された行にだけ指摘を出す([#19](https://github.com/kkun84/swarm-review/pull/19)、[#39](https://github.com/kkun84/swarm-review/pull/39))
- 実行1回の結果を、レビュー時点のファイルの中身と一緒に、SARIF 2.1.0の1つのファイル(`.review-history/<実行ID>.sarif`)にしてワークスペースに保存する([#23](https://github.com/kkun84/swarm-review/pull/23)、[#26](https://github.com/kkun84/swarm-review/pull/26)、[#34](https://github.com/kkun84/swarm-review/pull/34))
- レビュー中の作業ファイルをOSの一時フォルダに置き、終わったら消す([#34](https://github.com/kkun84/swarm-review/pull/34))
- 「レビュー履歴」ビューに実行と指摘があるファイルを並べ、レビュー時点のコードを読み取り専用で開いて、指摘をエディタのコメントで見る。マルチルートのワークスペースではフォルダごとに並べる([9512cb7](https://github.com/kkun84/swarm-review/commit/9512cb7)、[#42](https://github.com/kkun84/swarm-review/pull/42))
- 指摘のコメントは、書き手をツールの名前に、スレッドの見出しを観点名にし、レビューを終えた日時を出す([#44](https://github.com/kkun84/swarm-review/pull/44)、[#47](https://github.com/kkun84/swarm-review/pull/47))
- 履歴の実行をクリックすると、実行の概要をMarkdownのプレビューで開く。結果ファイルを読み込めなかった時は、その理由を出す([#48](https://github.com/kkun84/swarm-review/pull/48))
- 実行をごみ箱に移して消す([#5](https://github.com/kkun84/swarm-review/pull/5))
- 履歴ビューの歯車のボタンで、この拡張機能の設定を開く。拡張機能のコマンドはコマンドパレットに出さない([#14](https://github.com/kkun84/swarm-review/pull/14))
- 履歴フォルダを設定`swarmReview.historyFolder`で変える([9512cb7](https://github.com/kkun84/swarm-review/commit/9512cb7))
- レビュー結果を貼り付けてブラウザで見る、1つのHTMLのビューア(`dist/swarm-review-viewer.html`)を作る。名前を入力すると、指摘に返信し、状態を変えられる。終わったら「レビュー結果をコピー」で持ち帰る。「表をコピー」で指摘と対応の一覧をタブ区切りでコピーし、Excelに貼る([#45](https://github.com/kkun84/swarm-review/pull/45)、[#46](https://github.com/kkun84/swarm-review/pull/46)、[#56](https://github.com/kkun84/swarm-review/pull/56)、[#58](https://github.com/kkun84/swarm-review/pull/58))
- GitHubのプルリクエストをGitHub Actionsでレビューし、変更された行にレビューコメントを付けるアクション(`action.yml`)([#40](https://github.com/kkun84/swarm-review/pull/40))
- 書き出しスクリプトの`findings`で結果ファイルの指摘を読み、`reply`で指摘に返信する。状態の名前はGitHubのissueに合わせ、完了としてクローズ(`completed`)、予定なしとしてクローズ(`not_planned`、理由が要る)、再オープン(`open`)をする([#50](https://github.com/kkun84/swarm-review/pull/50)、[#51](https://github.com/kkun84/swarm-review/pull/51)、[#57](https://github.com/kkun84/swarm-review/pull/57))
- 書き出しスクリプトの`table`で、指摘と対応の一覧を、Excelでそのまま開けるBOM付きのCSVに書き出す([#54](https://github.com/kkun84/swarm-review/pull/54))
- VS Codeの指摘のコメントから返信する。返信欄の下の「完了としてクローズ」「予定なしとしてクローズ」(理由を書く)でクローズし、見出しの「再オープン」で戻す。履歴の実行の行に、対応を求める指摘の数を出す。結果ファイルをコピーし、他の人が返信した結果をクリップボードから取り込む([#52](https://github.com/kkun84/swarm-review/pull/52)、[#57](https://github.com/kkun84/swarm-review/pull/57)、[#62](https://github.com/kkun84/swarm-review/pull/62))
- レビューした後に指摘の行が変わったか消えた指摘を、VS Codeのコメントの見出しと書き出しスクリプトの`findings`で古い指摘として示す。コメントの見出しの「現在のファイルを開く」で、ワークスペースの今のファイルを指摘の行で開く。行が上下にずれただけなら、ずれた先の行で開く([#55](https://github.com/kkun84/swarm-review/pull/55))
- チャットで`/swarm-review-respond`を送ると、結果ファイルの対応を求める指摘をソースコードで直し、何をしたかを指摘ごとに返信として結果ファイルに書き足す。古い指摘は直さず、今のコードを読んで分かったことを返信する([#53](https://github.com/kkun84/swarm-review/pull/53)、[#55](https://github.com/kkun84/swarm-review/pull/55))
- レビューの担当者は、直し方が指摘の行の中だけで決まる指摘に、指摘の行を置き換える修正案を付ける。修正案は結果ファイルのSARIF標準の`fixes`に書き、書き出しスクリプトの`findings`で読める。`/swarm-review-respond`は修正案を確かめてから直しに使う([#66](https://github.com/kkun84/swarm-review/pull/66))
- VS Codeの指摘のコメントに、修正案の説明と、指摘の行をどう置き換えるかの差分を出す。指摘の行がレビューの後に変わっていなければ、見出しの「修正案を適用」で、ワークスペースの今のファイルの指摘の行を修正案の行に置き換える。保存はしない([#67](https://github.com/kkun84/swarm-review/pull/67))
- HTMLのビューアで、指摘の下に修正案の説明と差分を出す。「修正案の行をコピー」で置き換え後の行をコピーし、自分のエディタで指摘の行に貼る([#69](https://github.com/kkun84/swarm-review/pull/69))
- mainに変更が入るたびに、`.vsix`を添付したプレリリースをGitHubのReleasesに出す。拡張機能のページの「変更履歴」に、この一覧を出す([#65](https://github.com/kkun84/swarm-review/pull/65))
- GitHubのReleasesのプレリリースに、ブラウザで見るHTMLのビューア(`swarm-review-viewer.html`)も添付する([#76](https://github.com/kkun84/swarm-review/pull/76))
- レビューの概要に、レビューしたファイルを全て並べ、指摘の無かったファイルには「指摘なし」と出す。差分のレビューでは、指摘の無い変更や削除したファイルも変更の種類とともに出す([#81](https://github.com/kkun84/swarm-review/pull/81))
- レビューの概要の観点の名前をクリックすると、レビュー時点の観点ファイルを読み取り専用で開く([#82](https://github.com/kkun84/swarm-review/pull/82))
- 指摘のコメントの見出しの「観点を開く」で、指摘した観点のレビュー時点の観点ファイルをコードの横に開く([#83](https://github.com/kkun84/swarm-review/pull/83))
- レビュー時点のファイルや観点ファイルを開いたエディタの右上のボタン「レビューの概要を開く」で、そのレビューの概要を開く([#85](https://github.com/kkun84/swarm-review/pull/85))
- レビュー時点のファイルを開いたエディタの右上のボタン「現在のファイルを開く」で、ワークスペースの今のファイルを開く。カーソルの行がレビューの後も残っていれば、その行を開く([#91](https://github.com/kkun84/swarm-review/pull/91))
- 動作を試すための4種類のサンプルと、出るはずの指摘の一覧([#10](https://github.com/kkun84/swarm-review/pull/10))
- HTMLのビューアで、「クリップボードから読み込んで表示」を押すと、貼り付けなくてもレビュー結果を読み込める([#87](https://github.com/kkun84/swarm-review/pull/87))
- HTMLのビューアで、ファイルの名前の下に、そのファイルの指摘へ飛ぶリンクを出す。指摘に行(「3〜5行目」)と状態を出し、指摘の範囲の行に帯を付ける。要対応の指摘の無いファイルに✓を付ける([#87](https://github.com/kkun84/swarm-review/pull/87))
- HTMLのビューアで、コピーしていない返信か書きかけの返信がある間は、ページを離れる時と、別のレビュー結果を貼り付ける時に確かめる([#87](https://github.com/kkun84/swarm-review/pull/87))
- VS Codeでフォルダを開いていない時は、「レビュー履歴」ビューに「フォルダを開く」ボタンを出す。設定`swarmReview.historyFolder`がワークスペースフォルダの中の相対パスでない時は、既定のフォルダを使うことをビューに出す([#88](https://github.com/kkun84/swarm-review/pull/88))
- 「レビュー履歴」の実行の行を右クリックしたメニューからも、「エクスプローラーで表示」と「レビューを削除」を選べる([#88](https://github.com/kkun84/swarm-review/pull/88))
- 失敗の通知のうち、詳細がログにあるものに「ログを表示」のボタンを付ける([#89](https://github.com/kkun84/swarm-review/pull/89))
- 観点フォルダ(`originalUriBaseIds.CRITERIA`)の無い結果ファイルも開き、指摘の表示、絞り込み、返信、表の書き出しをする。観点を開くボタンと、観点ごとに終えたかの表示は出さない。観点の短い説明が無ければ、観点のIDで示す([#114](https://github.com/kkun84/reviewdesk/pull/114))
- HTMLのビューアで、結果ファイルを選ぶかページにドロップして開き、表示中のレビュー結果を結果ファイルとしてダウンロードする。ファイルから開いた時は元のファイル名で、`.reviewdesk.sarif`でも`.reviewdesk.json`でも終わらない名前は`.reviewdesk.sarif`で終わる名前に整えてダウンロードする([#115](https://github.com/kkun84/reviewdesk/pull/115))
- HTMLのビューアで、同じ実行の別の結果ファイルを選んで、その返信を表示中のレビュー結果に取り込む([#115](https://github.com/kkun84/reviewdesk/pull/115))
- 名前が`.reviewdesk.json`で終わる結果ファイルも、`.reviewdesk.sarif`と同じように、「レビュー履歴」に並べ、レビューの概要を開き、返信する。中身の形は同じで、レビューの結果は今までどおり`.reviewdesk.sarif`に保存する([#134](https://github.com/kkun84/reviewdesk/pull/134))
- チャットで`/reviewdesk-record`を送ると、普段のコードレビューの結果を、`/swarm-review`と同じ結果ファイルに保存する。自分で用意したレビューのスキルからも、`reviewdesk-record`と名前で指定して使える([#132](https://github.com/kkun84/reviewdesk/pull/132))
- 観点ファイルを使わないレビューの結果を保存し、VS CodeとHTMLのビューアで見る([#132](https://github.com/kkun84/reviewdesk/pull/132))
- 差分のレビューで、バージョン管理を使わずに、ワークスペースの中の2つのフォルダを比べる([#132](https://github.com/kkun84/reviewdesk/pull/132))
- スキルの書き出しスクリプトを、Node.jsが無い環境でも、LinuxとmacOSではPython 3.8以降、WindowsではPowerShellで動かす([#132](https://github.com/kkun84/reviewdesk/pull/132))

### Changed

- **Breaking:** 拡張機能の名前をReviewdeskに変える。コマンドと設定の名前を`reviewdesk.*`(履歴フォルダは`reviewdesk.historyFolder`)、結果ファイルの拡張子を`.reviewdesk.sarif`、HTMLのビューアを`reviewdesk-viewer.html`、指摘に対応するスキルを`/reviewdesk-respond`、書き出しスクリプトを`scripts/reviewdesk.mjs`にする。レビューのスキル`/swarm-review`の名前は変えない([#113](https://github.com/kkun84/reviewdesk/pull/113))
- 「レビュー履歴」ビューの一覧は、読み直しのボタンを押さなくても、履歴フォルダの結果ファイルが増えた、変わった、消えた時と、履歴フォルダができた、消えた時に自動で読み直す。読み直しのボタンは無くした。設定`files.watcherExclude`で履歴フォルダを除外していると、一覧は自動で変わらない([#63](https://github.com/kkun84/swarm-review/pull/63))
- スナップショットのパスか作業ツリーのフォルダがワークスペースの外を指すレビュー結果(`../`を含むパスや絶対パス)を開かず、読み込めなかった実行として理由を出す([#79](https://github.com/kkun84/swarm-review/pull/79))
- **Breaking:** 結果ファイルの名前を`YYYYMMDD-HHMMSS-<hex4>.swarm-review.sarif`に変え、履歴ビューでもファイルを直接開いた時でもレビューの概要がカスタムエディタで開くようにする。差分のレビューの概要からファイルを開いた時も差分ビューで開く([#80](https://github.com/kkun84/swarm-review/pull/80))
- 「レビュー履歴」の実行の行の説明を、「要対応2件 · src · 5件 / 4ファイル」のように、要対応の指摘の数、対象、件数の順にする。要対応の指摘の無い実行は、アイコンを合格の印にする([#88](https://github.com/kkun84/swarm-review/pull/88))
- 実行の概要に、要対応の指摘の数を出す。途中で止まった実行は、指摘が欠けていることを先頭で知らせる([#88](https://github.com/kkun84/swarm-review/pull/88))
- 「レビュー履歴」とHTMLのビューアのファイルの一覧で、フォルダを1つだけ持つフォルダを、その先と1行にまとめる(`src/app`)([#86](https://github.com/kkun84/swarm-review/pull/86))
- 「レビュー履歴」から開いたレビュー時点のコードのタブの名前を、「main.c (レビュー2026-12-11 17:13)」にする。差分のタブの名前も、パスではなくファイル名にする([#89](https://github.com/kkun84/swarm-review/pull/89))
- クローズした指摘のコメントを、ファイルを開いた時は畳んでおく。指摘の範囲の下線を、指摘のレベルに合わせてエラー、警告、情報の色にする([#89](https://github.com/kkun84/swarm-review/pull/89))
- VS Codeの指摘のコメントで、返信欄が空の間は「返信」と「予定なしとしてクローズ」を押せなくする。返信欄に、予定なしとしてクローズする場合は理由を入力するよう案内する([#89](https://github.com/kkun84/swarm-review/pull/89))
- レビューを削除する時の確認のボタンを「ごみ箱に移す」にし、結果ファイルがごみ箱に移ることを説明に出す([#88](https://github.com/kkun84/swarm-review/pull/88))
- 英語の表示で、件数に合わせて単数と複数を書き分ける(「1 finding in 1 file」)。ボタンの名前を「Close as Completed」「Close as Not Planned」にする([#88](https://github.com/kkun84/swarm-review/pull/88))
- HTMLのビューアの画面を、上の帯、左の概要とファイルの一覧、右のコードに分け、一覧とコードを別々にスクロールさせる。概要の先頭に要対応の指摘の数を出し、レベルごとの数と観点ごとの数を足す。途中で止まったレビューは、指摘が欠けていることを知らせる([#87](https://github.com/kkun84/swarm-review/pull/87))
- HTMLのビューアの「コピーしました。」を、4秒で消す([#87](https://github.com/kkun84/swarm-review/pull/87))
- HTMLのビューアのページの題を、レビューの対象にする([#87](https://github.com/kkun84/swarm-review/pull/87))
- **Breaking:** 対応するVS Codeのバージョンを1.150.0以上にする([#95](https://github.com/kkun84/swarm-review/pull/95))
- **Breaking:** 結果ファイルに観点フォルダの場所(`originalUriBaseIds.CRITERIA`)を書き、観点ファイルを開いたエディタの右上の「現在のファイルを開く」で、ワークスペースの今の観点ファイルを開く。観点フォルダの場所の無い、これより前の結果ファイルは開けない([#92](https://github.com/kkun84/swarm-review/pull/92))
- VS Codeで「レビュー履歴」の一覧の読み込み、ファイルを開いた時の指摘コメントの表示、元のファイルを編集した時の古い指摘の再判定を速くする([#96](https://github.com/kkun84/swarm-review/pull/96))
- **Breaking:** エージェントの返信では指摘を予定なしとしてクローズできないようにし、そのような返信のある結果ファイルは開かない。書き出しスクリプトの`reply`は、エージェントの`--state not_planned`と、今の状態から移れない状態への変更(完了した指摘をもう一度完了にするなど)を、理由と終了コード1で断る([#105](https://github.com/kkun84/swarm-review/pull/105))
- **Breaking:** 書き出しスクリプトの`reply`の出力の`reply`と、`findings`の出力の`replies`を、結果ファイルと同じ返信の形(`timeUtc`、`author`、`message.text`、`state`)にする([#105](https://github.com/kkun84/swarm-review/pull/105))
- 画面の文言を、「現在のファイルを開く」「修正案を適用」「要対応の指摘」「指摘があるファイル」のように、自然な日本語に直す。返信欄とレビュー中断の案内、スクリプトのエラーメッセージも、言い回しと表記(ブラウザ、エディタ、ビューア)を揃える([#107](https://github.com/kkun84/swarm-review/pull/107))
- 返信欄の案内、クリップボードを読み込めなかった時の知らせなどの言い回しを、自然な日本語に直す([#111](https://github.com/kkun84/swarm-review/pull/111))
- **Breaking:** 結果ファイルの形を版2にする。結果ファイルに形の版(`properties.reviewRun.formatVersion`)と実行のID(`automationDetails.guid`)を、返信にID(`id`)を書く。前の形の結果ファイルと、読めない版の結果ファイルは開かず、書き換えない([#114](https://github.com/kkun84/reviewdesk/pull/114))
- **Breaking:** 指摘の位置がレビュー時点のファイルの外にあると、`finish`が誤りとして挙げ、そのような結果ファイルは開かない。前はファイルの先頭行に「位置がファイルの外」と添えて出した([#114](https://github.com/kkun84/reviewdesk/pull/114))
- Reviewdeskの形に合わない修正案は、実行全体を開かないのではなく、修正案の無い指摘として出し、返信しても結果ファイルから消さない([#114](https://github.com/kkun84/reviewdesk/pull/114))
- 返信の時刻が、その指摘の最後の返信の時刻より前の時は、返信を書かずに理由を出す([#114](https://github.com/kkun84/reviewdesk/pull/114))
- HTMLのビューアの「別のレビュー結果を貼り付ける」を、別の結果ファイルを選んで開く「別のレビュー結果を開く」にし、返信を持ち帰る操作として「レビュー結果をダウンロード」を目立たせる([#115](https://github.com/kkun84/reviewdesk/pull/115))
- 画面とCSV出力、書き出しスクリプトの日本語の文言を見直し、不自然な言い回しや用語の揺れ(「重さ」を「重大度」に、「結果をコピー」を「レビュー結果をコピー」になど)を統一する([#117](https://github.com/kkun84/reviewdesk/pull/117))
- VS Codeのコメントをフローティングで表示し、コードの行を押し広げずに動かせるようにする。拡張機能の初回起動時に、設定`comments.thread.experimental.style`が未設定であればユーザー設定に`"floating"`を書き込む(他の拡張機能のコメントにも効き、後で設定を変えたり消したりしても書き戻さない)([#119](https://github.com/kkun84/reviewdesk/pull/119)、[#123](https://github.com/kkun84/reviewdesk/pull/123))
- VS Codeと書き出しスクリプトで、大きく変わったファイルの指摘を「古い指摘」と判定する条件を変える。行の並びが大きく変わったファイルでも、指摘の行が残っていれば、古い指摘にせずに今の行を示せることが増える。反対に、100万行ほどある極端に長いファイルでは、変更が少なくても、行が残っている指摘が古い指摘になることがある([#125](https://github.com/kkun84/reviewdesk/pull/125))
- `/swarm-review`の観点に、フォルダのほか、複数のファイルとエージェントスキルを指定できるようにする。観点ファイルの置き場所と書き方の決まりを無くし、フロントマターが無ければ、先頭の見出しかファイル名を観点の題にする([#132](https://github.com/kkun84/reviewdesk/pull/132))
- **Breaking:** 結果ファイルの形式のバージョンを3にし、観点のIDを観点ファイルのパスにする。前のバージョンの結果ファイルは開けない([#132](https://github.com/kkun84/reviewdesk/pull/132))
- **Breaking:** 書き出しスクリプトの`begin`、`check`、`finish`を、`validate`と`save`に置き換える。引数を全て名前付きにし、指摘ファイルの形をJSONにする。結果ファイルは`--result`で渡す([#132](https://github.com/kkun84/reviewdesk/pull/132))
- 結果ファイル、指摘ファイル、変更の一覧に要る項目が無い時に、「文字列ではありません」ではなく、項目が無いことと要る値の種類を示す
- 書き出しスクリプトの`reply`で、完了や再オープンにする時も、文の無い返信を断る
- 差分のレビューで、差分に出た削除、行の削除だけの変更、名前の変更が変更の一覧に無いか、種類が違う時に、書き出しスクリプトの`validate`と`save`が断る
- 書き出しスクリプトの`findings`を、レビューした時と違うフォルダで実行した時に、全ての指摘のファイルが消えたと答えずに、実行し直すフォルダを示して断る
- 食い違いのある結果ファイル(終えていない観点があるのに終えたとしている、指摘が変更前のファイルを指しているなど)を開かず、直す場所と理由を出す
- **Breaking:** GitHub Actionsのアクションは、`pull_request`以外のイベントで動かした時と、プルリクエストの先頭ではないコミットを取り出した時に、レビューを始めず、直し方を示して止まる。入力`base`は無くし、いつもプルリクエストのマージ先と比べる

### Removed

- **Breaking:** 書き出しスクリプトの`table`(CSVの書き出し)と、人として返信する`reply`を無くす。指摘の一覧はHTMLのビューアの「表をコピー」で取り出し、人の返信はVS CodeかHTMLのビューアで書く([#132](https://github.com/kkun84/reviewdesk/pull/132))

### Fixed

- VS Codeで指摘に返信するか状態を変えるか、返信を取り込むと、結果ファイルを開いているタブが閉じ、エクスプローラーから結果ファイルが一度消えるのを直す([#94](https://github.com/kkun84/swarm-review/pull/94))
- 指摘の終わりの行(`endLine`)がとても大きい時に、書き出しスクリプトの`check`と`finish`が長く止まるか、誤りの場所を示さずに失敗するのを直す([#79](https://github.com/kkun84/swarm-review/pull/79))
- HTMLのビューアの暗い配色で、選んだファイルの名前、エラーの文、指摘の状態が背景に近い色で読みにくいのを直す([#87](https://github.com/kkun84/swarm-review/pull/87))
- HTMLのビューアで、対象の名前が長いか幅が狭くて上の帯が2行になる時に、ファイルの一覧の上が帯の下に隠れるのを直す([#87](https://github.com/kkun84/swarm-review/pull/87))
- HTMLのビューアで、ファイルを切り替えても、前のファイルをスクロールした位置のままになるのを直す([#87](https://github.com/kkun84/swarm-review/pull/87))
- HTMLのビューアで、長い行を横にスクロールすると、指摘も一緒に画面の外へ出るのを直す([#87](https://github.com/kkun84/swarm-review/pull/87))
- HTMLのビューアで、レビュー結果を読み込んだ後と、貼り付ける画面に戻った後に、キーボードのフォーカスがページの先頭に戻るのを直す([#87](https://github.com/kkun84/swarm-review/pull/87))
- HTMLのビューアで、コードの文字がWindowsでビットマップの書体になるのを直す([#87](https://github.com/kkun84/swarm-review/pull/87))
- 書き出しスクリプトの`reply`で、空白だけの文の返信と、空白だけの理由で予定なしとしてクローズする返信を書けたのを直す([#105](https://github.com/kkun84/swarm-review/pull/105))
- 返信と返信の取り込みが続いた時に、先に書いた返信が消えることがある不具合を直す。同じ結果ファイルへの書き込みを1つずつ行い、書く直前に読み直して合わせる([#114](https://github.com/kkun84/reviewdesk/pull/114))
- 返信を書く時と取り込む時に、他のツールが書いた抑制(`suppressions`)と、返信の知らない項目を消してしまう不具合を直す([#114](https://github.com/kkun84/reviewdesk/pull/114))
- レビュー時点のファイルを開いたままVS Codeを再起動するか、ウィンドウを再読み込みすると、復元されたタブがエラーになり、コードも指摘も表示されないのを直す([#123](https://github.com/kkun84/reviewdesk/pull/123))
- HTMLのビューアで、ほとんどの行が変わった大きなファイルの差分を開くと、画面が数秒止まるのを直す。変更が大きすぎて行ごとに比べられない時は、比較を省いたことを知らせ、変更後のコードと指摘をすぐに表示する([#125](https://github.com/kkun84/reviewdesk/pull/125))
- HTMLのビューアで、行の多いファイルを開いている時に返信や名前を入力すると、1文字ごとに画面全体を作り直して文字が遅れて出るのを直し、遅れを短くする([#125](https://github.com/kkun84/reviewdesk/pull/125))
- 返信や取り込みで実行の表示が変わった直後に、「レビュー履歴」の実行の行のボタンか右クリックのメニューの操作(「エクスプローラーで表示」「レビュー結果をコピー」「クリップボードから返信を取り込む」「レビューを削除」)を選ぶと、「このコマンドの引数が正しくありません。」と出て失敗することがあるのを直す。実行が増えた、減った、並びが変わった直後は、まだ失敗することがある([#127](https://github.com/kkun84/reviewdesk/pull/127))
- 書き出しスクリプトが、ワークスペースの外を指すシンボリックリンクやジャンクションを通して、ワークスペースの外のファイルを読み書きするのを直す([#132](https://github.com/kkun84/reviewdesk/pull/132))
- 書き出しスクリプトの`reply`で、ディスクの空きが足りないなどで書き込みが途中で失敗した時に、書きかけの一時ファイルが履歴フォルダに残るのを直す([#132](https://github.com/kkun84/reviewdesk/pull/132))
- 設定`reviewdesk.historyFolder`を変えているリポジトリで、GitHub Actionsのアクションが保存した結果を見つけられずに失敗するのを直す([#132](https://github.com/kkun84/reviewdesk/pull/132))
- `.review-history`がシンボリックリンクのリポジトリで、GitHub Actionsのアクションが保存した結果を見つけられずに失敗するのを直す([#132](https://github.com/kkun84/reviewdesk/pull/132))
- 書き出しスクリプトの`reply`を同じ結果ファイルに同時に実行すると、成功と表示した返信が消えることがあるのを直す([#132](https://github.com/kkun84/reviewdesk/pull/132))
- 書き出しスクリプトの`reply`に、大文字と小文字の違う名前、Windowsの短い名前、シンボリックリンクで結果ファイルを渡すと、結果ファイルの名前が変わるか、リンクが普通のファイルに置き換わるのを直す([#132](https://github.com/kkun84/reviewdesk/pull/132))
- 書き出しスクリプトの引数に、Windowsの短い名前(`PROGRA~1`など)やシンボリックリンクを通る絶対パスでワークスペースの中を指すと、ワークスペースの外として拒まれることがあるのを直す([#132](https://github.com/kkun84/reviewdesk/pull/132))
- `files.watcherExclude`で履歴フォルダを監視から除外していると、「クリップボードから返信を取り込む」で取り込んだ返信が画面に出ないのを直す([#136](https://github.com/kkun84/reviewdesk/pull/136))
- 差分のレビューで、差分を作った後にファイルが書き換わっても保存に成功し、指摘が違う行に付くのを直す。書き出しスクリプトの`validate`と`save`が、差分の行を変更前と変更後のファイルと比べ、違えばファイルと行を示して断る([#133](https://github.com/kkun84/reviewdesk/issues/133))
- 差分のレビューの結果ファイルに、リポジトリのURLの認証情報(ユーザー名、パスワード、トークン。SSHのユーザー名は残す)と、手元のリポジトリのフォルダの場所が残るのを直す
- 差分のレビューで、比べた状態の名前に`{`か`}`がある時(`stash@{0}`など)、SARIFの決まりに合わせてエスケープして書く。`{0}`のような文字をエスケープせずに書いた結果ファイルは、理由を示して開かない
- HTMLのビューアで、ファイルの一覧にマウスを重ねた時に、✓の文字が背景に対して薄くなり過ぎるのを直す
- HTMLのビューアで、返信を保存していないことの知らせが、スクリーンリーダーで読み上げられないことがあるのを直す
- HTMLのビューアで、レビュー結果のコピーが終わる前に返信を足すか取り込むと、コピーに入っていない返信まで保存済みとして扱い、ページを離れる時に確認を出さないのを直す([#139](https://github.com/kkun84/reviewdesk/pull/139))
- マルチルートのワークスペースで、1つのフォルダの履歴を読めないと、他のフォルダの履歴も「レビュー履歴」に出ないのを直す([#139](https://github.com/kkun84/reviewdesk/pull/139))
- VS Codeの「修正案を適用」で、エディタが変更を受け付けなかった時に何も知らせないのを直す。「現在のファイルを開く」と「修正案を適用」で、ファイルを開けない時は、開けないファイルを通知に出す([#139](https://github.com/kkun84/reviewdesk/pull/139))
- レビューの概要で、レビュー時点の中身が結果ファイルに無い観点の名前が、押しても何も開かないリンクになるのを直す([#139](https://github.com/kkun84/reviewdesk/pull/139))

[Unreleased]: https://github.com/kkun84/reviewdesk/commits/main/
