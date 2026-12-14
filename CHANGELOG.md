# Changelog

この拡張機能の利用者に関わる変更を書きます。書き方は[Keep a Changelog 2.0.0](https://keepachangelog.com/en/2.0.0/)に従います。変更の種類の見出しは英語のまま、項目を日本語で書きます。

安定版はまだリリースしていません。mainに変更が入るたびに、[GitHubのReleases](https://github.com/kkun84/swarm-review/releases)にプレリリースを出し、`.vsix`を添付します。プレリリースの変更はUnreleasedの節に書きます。

## [Unreleased]

### Added

- チャットで`/swarm-review`を送ると、レビュー観点のMarkdownファイル(観点ファイル)1件につきサブエージェントを1体起動し、同時に最大10体でソースコードをレビューする([9512cb7](https://github.com/kkun84/swarm-review/commit/9512cb7))
- 観点ファイルのフロントマターに、観点の題(`shortDescription`)と説明(`fullDescription`)と、詳しく説明したページ(`helpUri`)を書く([#37](https://github.com/kkun84/swarm-review/pull/37))
- ファイルやフォルダのほか、GitやSVNのブランチ、コミット、リビジョン、未コミットの変更の差分をレビューする([#18](https://github.com/kkun84/swarm-review/pull/18)、[#29](https://github.com/kkun84/swarm-review/pull/29))
- 差分のレビューでは、変更後の側の、変更された行にだけ指摘を出す([#19](https://github.com/kkun84/swarm-review/pull/19)、[#39](https://github.com/kkun84/swarm-review/pull/39))
- 実行1回の結果を、レビュー時点のファイルの中身と一緒に、SARIF 2.1.0の1つのファイル(`.review-history/<実行ID>.sarif`)にしてワークスペースに保存する([#23](https://github.com/kkun84/swarm-review/pull/23)、[#26](https://github.com/kkun84/swarm-review/pull/26)、[#34](https://github.com/kkun84/swarm-review/pull/34))
- レビュー中の作業ファイルをOSの一時フォルダに置き、終わったら消す([#34](https://github.com/kkun84/swarm-review/pull/34))
- 「レビュー履歴」ビューに実行と指摘の付いたファイルを並べ、レビュー時点のコードを読み取り専用で開いて、指摘をエディタのコメントで見る。マルチルートのワークスペースではフォルダごとに並べる([9512cb7](https://github.com/kkun84/swarm-review/commit/9512cb7)、[#42](https://github.com/kkun84/swarm-review/pull/42))
- 指摘のコメントは、書き手を道具の名前に、スレッドの見出しを観点名にし、レビューを終えた日時を出す([#44](https://github.com/kkun84/swarm-review/pull/44)、[#47](https://github.com/kkun84/swarm-review/pull/47))
- 履歴の実行をクリックすると、実行の概要をMarkdownのプレビューで開く。結果ファイルを読み込めなかった時は、その理由を出す([#48](https://github.com/kkun84/swarm-review/pull/48))
- 実行をゴミ箱に移して消す([#5](https://github.com/kkun84/swarm-review/pull/5))
- 履歴ビューの歯車のボタンで、この拡張機能の設定を開く。拡張機能のコマンドはコマンドパレットに出さない([#14](https://github.com/kkun84/swarm-review/pull/14))
- 履歴フォルダを設定`swarmReview.historyFolder`で変える([9512cb7](https://github.com/kkun84/swarm-review/commit/9512cb7))
- 結果のSARIFを貼り付けてブラウザーで見る、1つのHTMLのビューアー(`dist/swarm-review-viewer.html`)を作る([#45](https://github.com/kkun84/swarm-review/pull/45)、[#46](https://github.com/kkun84/swarm-review/pull/46))
- GitHubのプルリクエストをGitHub Actionsでレビューし、変更された行にレビューコメントを付けるアクション(`action.yml`)([#40](https://github.com/kkun84/swarm-review/pull/40))
- Review Boardのレビュー依頼に、差分のレビューの指摘をレビューコメントとして投稿する([#41](https://github.com/kkun84/swarm-review/pull/41))
- 書き出しスクリプトの`findings`で結果ファイルの指摘を読み、`reply`で指摘に返信して、状態を未対応、対応済み、対応しないに変える([#50](https://github.com/kkun84/swarm-review/pull/50)、[#51](https://github.com/kkun84/swarm-review/pull/51))
- VS Codeの指摘のコメントから返信し、状態を対応済み、対応しない(理由を書く)、未対応に変える。履歴の実行の行に、対応を求める指摘の数を出す。結果ファイルをコピーし、ほかの人が返信した結果をクリップボードから取り込む([#52](https://github.com/kkun84/swarm-review/pull/52))
- チャットで`/swarm-review-respond`を送ると、結果ファイルの対応を求める指摘をソースコードで直し、何をしたかを指摘ごとに返信として結果ファイルに書き足す([#53](https://github.com/kkun84/swarm-review/pull/53))
- mainに変更が入るたびに、`.vsix`を添付したプレリリースをGitHubのReleasesに出す。拡張機能のページの「変更履歴」に、この一覧を出す([#65](https://github.com/kkun84/swarm-review/pull/65))
- 動作を試すための4種類のサンプルと、出るはずの指摘の一覧([#10](https://github.com/kkun84/swarm-review/pull/10))

[Unreleased]: https://github.com/kkun84/swarm-review/commits/main/
