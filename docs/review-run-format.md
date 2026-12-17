# レビュー結果の保存形式

Swarm Reviewのスキルは、レビューの実行1回分を、履歴ルートの直下の1つのSARIF 2.1.0のファイル(結果ファイル)に保存する。指摘があるファイルの中身(スナップショット)も、結果ファイルの`artifacts[].contents.text`に入れる。拡張機能の履歴ビューは、結果ファイルを読み取り専用で開く。

書き出しは`src/core/review-run.ts`、読み込みは`src/core/parse-run.ts`にある。読み手は、書き手が書く形だけを読む。

情報はSARIFの標準の項目に置く。標準に置き場の無いものだけを、独自の項目`properties.reviewRun`に置く。独自の項目は次の3つである。

- `runs[0].properties.reviewRun.baseRevision`: 差分のレビューで比べた変更前のリビジョン。SARIFの`versionControlProvenance`はレビューしたファイルのリビジョンを書く項目で、比べた先のリビジョンを書く項目が無い。形は`versionControlProvenance`の要素(versionControlDetails)から`mappedTo`を除いたもの
- `artifacts[].properties.reviewRun.previous`: 差分のレビューで、変更後のファイルと組になる変更前のファイル。SARIFの`roles`は`renamed`を表せるが、元のファイルを指す項目が無い
- `results[].properties.reviewRun.replies`: 指摘への返信と状態の変更の記録。SARIFには、指摘への返信や、誰がいつ対応したかを並べる項目が無い

指摘の修正案は、SARIFの標準の項目`results[].fixes`に書く(「修正案」)。

レビューの後に返信や状態を足す時は、同じ結果ファイルを書き換える。書き換えるのは`results[].suppressions`と`results[].properties.reviewRun.replies`だけで、それ以外の項目は変えない(「返信と状態」)。

## 結果ファイル

```text
<履歴ルート>/                               既定は .review-history(設定 swarmReview.historyFolder)
  20261211-171300-3fa9.swarm-review.sarif  実行ID + .swarm-review.sarif。実行IDは現地の開始時刻(YYYYMMDD-HHMMSS) + 16進4桁の乱数
```

- 拡張子は複合拡張子`.swarm-review.sarif`にする。末尾を`.sarif`に保って標準のSARIF 2.1.0のツールでそのまま読めるようにしつつ、どのフォルダに置かれた結果ファイルでも他のツールの`.sarif`と区別してSwarm Reviewのカスタムエディタで開けるようにするためである
- 実行IDは人がファイルを見分けるための名前で、レビューを始めたPCの現地の時刻で書く。同じ秒に2つ始めても、乱数で区別する
- 正確な開始時刻は、結果ファイルの中の`invocations[0].startTimeUtc`(UTC)にある。履歴の一覧はこの時刻で並べる。読めない結果ファイルは、名前の時刻で並べる
- 書き出しスクリプトは`<実行ID>.swarm-review.sarif.<乱数>.tmp`に書いてから`<実行ID>.swarm-review.sarif`に名前を変える。拡張機能は、返信と取り込みで結果ファイルをその場で書き換える。読み手は、履歴ルートの直下の`.swarm-review.sarif`で終わるファイルだけを実行として扱う
- スナップショットは、指摘があるテキストファイルだけを`artifacts`に入れる。差分のレビューで、変更したファイルに指摘があれば、その変更の変更前と変更後の両方を入れる
- レビューしたファイルは、指摘が無くても全て`artifacts`に挙げる。スナップショットの無いファイルは、中身(`contents`)の無い要素にする。ビューアは、これを使って指摘の無かったファイルを見せる
- 履歴ルートはバージョン管理に入れない(SVNは`svn:ignore`、gitは`.gitignore`)。人に渡す時は、結果ファイルを渡す

## ファイルの場所

ファイルとフォルダは`artifactLocation`の`uri`と`uriBaseId`の組で指す(SARIF 2.1.0 §3.4)。

| レビュー       | `uriBaseId`                       | `uri`                                |
| -------------- | --------------------------------- | ------------------------------------ |
| パスのレビュー | `%SRCROOT%`(ワークスペース)       | ワークスペースからの相対パス         |
| 差分のレビュー | `BEFORE`(変更前)か`AFTER`(変更後) | その側の状態のフォルダからの相対パス |

- `uri`は相対参照で、区切りは`/`。区切りの間の各部分をパーセントエンコードする(`a b.c`は`a%20b.c`、`日本語`は`%E6%97%A5%E6%9C%AC%E8%AA%9E`)
- ワークスペースそのものは`./`と書く
- `%SRCROOT%`は`originalUriBaseIds`に宣言しない。読み手がワークスペースのフォルダとして解決する
- 観点フォルダは、`originalUriBaseIds`の`CRITERIA`に、`uri`をワークスペースからの観点フォルダの相対パスに`/`を付けたもの、`uriBaseId`を`%SRCROOT%`として書く。どのレビューでも書く。観点ファイルは、`CRITERIA`を基準に`<観点のid>.md`の場所にある。ビューアは、これを使ってワークスペースの今の観点ファイルを開く

## 結果ファイルの例

`src/app`フォルダと`README.md`をレビューし、`security/input`の観点を終えずに保存した実行の例。`src/app`の中の`main.c`には指摘があり、`util.c`には指摘が無い。

````json
{
  "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
  "version": "2.1.0",
  "runs": [
    {
      "tool": {
        "driver": {
          "name": "swarm-review",
          "fullName": "swarm-review 0.1.0",
          "version": "0.1.0",
          "informationUri": "https://github.com/kkun84/swarm-review",
          "rules": [
            {
              "id": "naming",
              "shortDescription": { "text": "命名規則" },
              "fullDescription": {
                "text": "変数や関数の名前から、その役割が読み取れるかを見る。"
              },
              "helpUri": "https://example.com/review-guide/naming",
              "help": {
                "text": "変数や関数の名前から、その役割が読み取れるかを見る。",
                "markdown": "```markdown\n# 命名規則\n\n変数名は役割を表す。\n\n```"
              }
            },
            {
              "id": "security/input",
              "shortDescription": { "text": "入力検証" },
              "fullDescription": {
                "text": "外からの値を、使う前に検証しているかを見る。"
              },
              "help": {
                "text": "外からの値を、使う前に検証しているかを見る。",
                "markdown": "```markdown\n# 入力検証\n\n外からの値を検証する。\n\n```"
              }
            }
          ]
        }
      },
      "invocations": [
        {
          "executionSuccessful": false,
          "startTimeUtc": "2026-12-11T08:13:00.000Z",
          "endTimeUtc": "2026-12-11T08:21:40.000Z",
          "toolExecutionNotifications": [
            {
              "level": "error",
              "message": { "text": "この観点のレビューを終えていません" },
              "associatedRule": { "id": "security/input", "index": 1 }
            }
          ]
        }
      ],
      "originalUriBaseIds": {
        "CRITERIA": { "uri": "review-criteria/", "uriBaseId": "%SRCROOT%" }
      },
      "columnKind": "utf16CodeUnits",
      "artifacts": [
        {
          "location": { "uri": "src/app/main.c", "uriBaseId": "%SRCROOT%" },
          "roles": ["analysisTarget"],
          "contents": {
            "text": "int main(void) {\n  int tmp2 = 0;\n  return tmp2;\n}\n"
          }
        },
        {
          "location": { "uri": "README.md", "uriBaseId": "%SRCROOT%" },
          "roles": ["analysisTarget"]
        },
        {
          "location": { "uri": "src/app", "uriBaseId": "%SRCROOT%" },
          "roles": ["analysisTarget", "directory"]
        },
        {
          "location": { "uri": "src/app/util.c", "uriBaseId": "%SRCROOT%" },
          "roles": ["analysisTarget"]
        }
      ],
      "results": [
        {
          "guid": "0f8fad5b-d9cb-469f-a165-70867728950e",
          "ruleId": "naming",
          "ruleIndex": 0,
          "level": "warning",
          "message": { "text": "変数名tmp2は役割が読み取れない。" },
          "locations": [
            {
              "physicalLocation": {
                "artifactLocation": {
                  "uri": "src/app/main.c",
                  "uriBaseId": "%SRCROOT%",
                  "index": 0
                },
                "region": { "startLine": 2, "startColumn": 7, "endColumn": 11 }
              }
            }
          ],
          "suppressions": []
        }
      ]
    }
  ]
}
````

## 各項目

| 項目                                        | 決まり                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runs`                                      | 要素は1つだけ                                                                                                                                                                                                                                                                                                                                                                                                     |
| `tool.driver`                               | `name`と`version`はスキルの名前とバージョン。`fullName`は名前とバージョンを空白でつないだもの(§3.19.9)。`informationUri`はリポジトリのURL                                                                                                                                                                                                                                                                         |
| `tool.driver.rules[]`                       | レビュー観点1件につき1要素。`id`は、観点フォルダからの相対パスから`.md`を除いたもの。`shortDescription.text`は、観点ファイルのフロントマターの`shortDescription`。`fullDescription.text`と`help.text`は、フロントマターの`fullDescription`。`helpUri`は、フロントマターに`helpUri`がある時だけ書く。`help.markdown`は、観点ファイルからフロントマターを除いた本文を、言語名`markdown`のコードブロックに入れたもの |
| `invocations[0]`                            | 開始(`startTimeUtc`)と終了(`endTimeUtc`)の時刻。SARIFの日時の形(§3.9、UTCのISO 8601で末尾が`Z`)で書く。終了の時刻は、ビューアが指摘のコメントの日時に使う。全ての観点を終えていなければ`executionSuccessful: false`                                                                                                                                                                                               |
| `invocations[0].toolExecutionNotifications` | 終えていない観点1件につき1要素。全て終えていれば空の配列。`level`は`error`、`associatedRule`はその観点の`id`と`index`                                                                                                                                                                                                                                                                                             |
| `originalUriBaseIds`                        | どのレビューでも`CRITERIA`(観点フォルダ)を書く。差分のレビューでは`BEFORE`と`AFTER`(比べた2つの状態)も書く。「ファイルの場所」と「差分のレビュー」                                                                                                                                                                                                                                                                |
| `columnKind`                                | `utf16CodeUnits`。VS Codeの`Position.character`と同じ単位                                                                                                                                                                                                                                                                                                                                                         |
| `artifacts[]`                               | 指摘があるファイルのスナップショットと、レビューしたファイルと、パスのレビューの対象                                                                                                                                                                                                                                                                                                                              |
| `artifacts[].roles`                         | `analysisTarget`はレビューを頼まれたもの。パスのレビューでは頼まれた対象とレビューしたファイル、差分のレビューでは変更したファイル(削除したファイルは変更前、それ以外は変更後)。`resultFile`は、それ以外で指摘があるファイル。パスのレビューで対象に頼まれたフォルダには`directory`も付ける(§3.24.6)                                                                                                              |
| `artifacts[].contents.text`                 | 元のファイルの中身。書き手はUTF-8として読んで入れる。中身の無い要素は、指摘の無いレビューしたファイルか、パスのレビューの対象で、スナップショットではない                                                                                                                                                                                                                                                         |
| `results[].guid`                            | 指摘を特定するUUID(小文字の16進数、8-4-4-4-12の形)。返信と状態の宛先になる。1つの実行の中で重ならない                                                                                                                                                                                                                                                                                                             |
| `results[].ruleId`                          | 指摘の観点の`id`。`ruleIndex`はその`rules`の添字                                                                                                                                                                                                                                                                                                                                                                  |
| `results[].level`                           | `error`、`warning`、`note`のどれか。意味は「指摘の重さ」                                                                                                                                                                                                                                                                                                                                                          |
| `results[].message`                         | `text`だけを書く                                                                                                                                                                                                                                                                                                                                                                                                  |
| `results[].locations`                       | 要素は1つだけ。`artifactLocation.index`は`artifacts`の添字で、指す要素には`contents.text`がある                                                                                                                                                                                                                                                                                                                   |
| `results[].suppressions`                    | 予定なしとしてクローズした指摘は1要素(`kind`は`external`、`status`は`accepted`、`justification`は理由)。それ以外は空の配列                                                                                                                                                                                                                                                                                        |
| `results[].fixes`                           | 修正案がある時だけ書く。要素は1つだけ。「修正案」                                                                                                                                                                                                                                                                                                                                                                 |
| `results[].properties.reviewRun.replies`    | 返信がある時だけ書く。「返信と状態」                                                                                                                                                                                                                                                                                                                                                                              |
| `region`                                    | 行と列は1始まり。`endColumn`は範囲の最後の文字の次の列。`startColumn`が無ければ行頭から、`endColumn`が無ければ終了行の末尾まで。`endLine`が無ければ`startLine`と同じ                                                                                                                                                                                                                                              |

パスのレビューの対象は、`analysisTarget`の要素のうち、他の`analysisTarget`の要素の中に無いものである。対象のファイルに指摘があれば、そのスナップショットの要素が対象も兼ねる。

パスのレビューでレビューしたファイルは、`analysisTarget`の要素のうち`directory`の無いものである。書き手は、対象のファイルと、対象のフォルダの中の全てのファイルを挙げる。ただし、履歴フォルダの中と、`.git`、`.svn`、`.hg`、`node_modules`のフォルダの中は挙げない。挙げたファイルに指摘があれば、そのスナップショットの要素がレビューしたファイルも兼ねる。

SARIFの`region`とVS Codeの`Range`の変換は、行と列からそれぞれ1を引くだけである(`src/core/position.ts`)。

文の書き方は、SARIFの決まりに従う。

- `message.text`、`shortDescription.text`、`fullDescription.text`、`help.text`は書式の無い文で、Markdownの記号やHTMLのタグを含まない(§3.11.3)。指摘の文は、レビューの担当者が書式の無い文で書く
- `help.markdown`はGitHub Flavored Markdownで、HTMLを含めない(§3.11.4)。観点ファイルにHTMLがあってもそのまま表示されるよう、観点ファイルの中身はコードブロックに入れる。コードブロックの区切りのバッククォートは、中身にある一番長いバッククォートの並びより1つ長くし、3つ以上にする
- 文の中の`{`と`}`は`{{`と`}}`と書く(§3.11.5)。読み手は`{0}`のような置き場所を`arguments`の要素に置き換え、`{{`と`}}`を戻して読む

## 指摘の重さ

`level`はSARIFの3つの値をそのまま使う。独自の値を足すと、他のSARIFのビューアで読めなくなるためである。

| `level`   | 意味                     | 対応     |
| --------- | ------------------------ | -------- |
| `error`   | 重大な問題               | 求める   |
| `warning` | 問題                     | 求める   |
| `note`    | 小さな問題か、改善の機会 | 求めない |

「問題かどうかを人に判断してほしい」という分類(SARIFの`kind: review`)は使わない。確信を持てない点も、レビューの担当者が`warning`か`note`に決める。

## 修正案

レビューの担当者は、指摘に修正案を1つ付けられる。修正案は、指摘の行を丸ごと置き換える行の並びで、SARIFの`fixes`(§3.55)に書く。MicrosoftのSARIF Viewerは修正案をクイックフィックスとして当て、reviewdogはGitHubのプルリクエストのレビューコメントで提案(suggestion)にする。

```json
{
  "guid": "0f8fad5b-d9cb-469f-a165-70867728950e",
  "ruleId": "naming",
  "ruleIndex": 0,
  "level": "warning",
  "message": { "text": "変数名tmp2は役割が読み取れない。" },
  "locations": [
    {
      "physicalLocation": {
        "artifactLocation": { "uri": "src/app/main.c", "uriBaseId": "%SRCROOT%", "index": 0 },
        "region": { "startLine": 2, "endLine": 3 }
      }
    }
  ],
  "fixes": [
    {
      "description": { "text": "役割の分かる名前countにする" },
      "artifactChanges": [
        {
          "artifactLocation": { "uri": "src/app/main.c", "uriBaseId": "%SRCROOT%", "index": 0 },
          "replacements": [
            {
              "deletedRegion": { "startLine": 2, "endLine": 3 },
              "insertedContent": { "text": "  int count = 0;\n  return count;" }
            }
          ]
        }
      ]
    }
  ],
  "suppressions": []
}
```

| 項目                                   | 決まり                                                                                                                       |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `description.text`                     | 修正案の説明。書式の無い文で、`{`と`}`は`{{`と`}}`と書く                                                                     |
| `artifactChanges`                      | 要素は1つだけ。`artifactLocation`は指摘の`artifactLocation`と同じ。修正案は指摘があるファイルだけを変える                    |
| `replacements`                         | 要素は1つだけ。指摘の行(`region`の開始行から終了行まで。終了列が1で終了行が開始行より後なら、終了行の前の行まで)を置き換える |
| `replacements[0].deletedRegion`        | 行を置き換える時は、指摘の行の`startLine`と`endLine`だけを書き、列を書かない。終了行の改行は残る(§3.30.2)                    |
| `replacements[0].insertedContent.text` | 置き換え後の行を、スナップショットの最初の改行(無ければLF)でつないだもの。最後の行の後には改行を付けない                     |

行を消す修正案(置き換え後の行が無いもの)は、行の改行も消すため、`deletedRegion`に列を書く。`insertedContent.text`は空にする。

- 指摘の行の後に行があれば、指摘の開始行の1列目から、終了行の次の行の1列目までを消す(`{ "startLine": 2, "startColumn": 1, "endLine": 4, "endColumn": 1 }`)
- 指摘の行がファイルの最後で、前に行があれば、前の行の末尾から終了行の末尾までを消す
- ファイルの全ての行を消す時は、行だけの範囲を消す

読み手は、`deletedRegion`と`insertedContent.text`から置き換え後の行を読み、同じ行を書き手の規則で書き直して一致するかを確かめる。一致しない修正案、指摘があるファイル以外を変える修正案、2つ以上の修正案のある指摘は、実行全体を開かない(「開けない実行」)。

他のビューアでの扱いには、次の制約がある(2026-12-14に各ツールのソースで確認)。

- MicrosoftのSARIF Viewerは、範囲の開始を行の最初の空白でない文字まで進めるため、字下げのある行の置き換えでは、元の字下げの後ろに置き換え後の行が入る
- reviewdogは、列の付いた`deletedRegion`の行をバイト数で切るため、ファイルの最後の行を消す修正案で、前の行か消す行にASCII以外の文字があると、提案の行が崩れる。行を消す修正案で、消す範囲の次の行が差分の中に無ければ、提案にできず、コメントに提案の誤り(reviewdog suggestion error)を折りたたんで添える

## 返信と状態

指摘の状態は、オープン(`open`)、クローズ(完了)(`completed`)、クローズ(予定なし)(`not_planned`)の3つである。名前と値は、GitHubのissueの状態とクローズの理由(`state_reason`)に合わせる。返信が無ければオープンで、状態を変えた返信があれば、そのうち最後の返信の状態になる。要対応の指摘として数えるのは、`error`と`warning`のうち状態がオープンの指摘である。

返信は、予定なしとしてクローズした理由と、誰がどう対応したかを残すために書く。宛先、通知、未読は無い。

```json
{
  "guid": "0f8fad5b-d9cb-469f-a165-70867728950e",
  "ruleId": "naming",
  "ruleIndex": 0,
  "level": "warning",
  "message": { "text": "変数名tmp2は役割が読み取れない。" },
  "locations": [
    {
      "physicalLocation": {
        "artifactLocation": { "uri": "src/app/main.c", "uriBaseId": "%SRCROOT%", "index": 0 },
        "region": { "startLine": 2, "startColumn": 7, "endColumn": 11 }
      }
    }
  ],
  "suppressions": [
    {
      "kind": "external",
      "status": "accepted",
      "justification": "外部の仕様書の名前に合わせている。"
    }
  ],
  "properties": {
    "reviewRun": {
      "replies": [
        {
          "timeUtc": "2026-12-12T01:00:00.000Z",
          "author": { "name": "GitHub Copilot", "kind": "agent" },
          "message": { "text": "変数名をcountに変えた。" },
          "state": "completed"
        },
        {
          "timeUtc": "2026-12-12T02:30:00.000Z",
          "author": { "name": "suzuki", "kind": "person" },
          "message": { "text": "外部の仕様書の名前に合わせている。" },
          "state": "not_planned"
        }
      ]
    }
  }
}
```

| 項目           | 決まり                                                                                                                |
| -------------- | --------------------------------------------------------------------------------------------------------------------- |
| `timeUtc`      | 返信を書いた時刻。SARIFの日時の形(§3.9)                                                                               |
| `author.name`  | 書いた人の名前。人ならOSのユーザー名、エージェントならエージェントの名前。空白だけにしない                            |
| `author.kind`  | 人なら`person`、エージェントなら`agent`                                                                               |
| `message.text` | 返信の文。書式の無い文で、`{`と`}`はそのまま書く。状態を変えない返信と、`not_planned`にする返信では空白だけにもしない |
| `state`        | 状態を変える時だけ書く。`open`、`completed`、`not_planned`のどれか。エージェントの返信は`not_planned`にしない         |

- 返信は書いた順に並べる。足す時は最後に足し、前の返信は書き換えない
- 予定なしとしてクローズすると決めるのは人だけである。エージェント(`author.kind`が`agent`)の返信で`not_planned`にしない
- 返信を新しく足す時は、今の状態から移れる状態にだけ変える。オープンからは`completed`か`not_planned`に、クローズからは`open`に変えられる。状態を変えない返信は、どの状態の指摘にも足せる。結果ファイルを読む時と、2つの結果ファイルの返信を合わせる時は、この移り方を確かめない。別々に足した返信を合わせると、`completed`にする返信が2つ続くことがある
- 予定なしとしてクローズしたことは`suppressions`でも表す。状態が`not_planned`の指摘は、最後に`not_planned`とした返信の文を理由(`justification`)にした要素を1つ持つ。それ以外の指摘の`suppressions`は空の配列である。MicrosoftのSARIF Viewerは`suppressions`のある指摘を既定で隠し、reviewdogは投稿しない
- `status`の`underReview`は使わない。ツールによって、抑制されていないと読むものと抑制済みと読むものがある
- 実行をまたいだ指摘の突き合わせ(`baselineState`、`fingerprints`)はしない。AIの指摘は毎回文が変わり、同じ指摘かを確かめられない
- 2つの結果ファイルの返信を合わせる時は、指摘の`guid`の並びが同じファイルだけを合わせる。同じ返信は1つにし、時刻の順に並べる

## 差分のレビュー

`originalUriBaseIds`に`BEFORE`があれば差分のレビュー、無ければパスのレビューである。次は、`main`ブランチの`src/old.c`を`src/new name.c`に名前を変え、`src/util.c`を変更したコミットを、`main`と比べた差分の例(`tool`と`invocations`は「結果ファイルの例」と同じ形なので一部を省く)。

````json
{
  "version": "2.1.0",
  "runs": [
    {
      "tool": {
        "driver": {
          "name": "swarm-review",
          "fullName": "swarm-review 0.1.0",
          "version": "0.1.0",
          "rules": [
            {
              "id": "naming",
              "shortDescription": { "text": "命名規則" },
              "fullDescription": {
                "text": "変数や関数の名前から、その役割が読み取れるかを見る。"
              },
              "help": {
                "text": "変数や関数の名前から、その役割が読み取れるかを見る。",
                "markdown": "```markdown\n# 命名規則\n\n変数名は役割を表す。\n\n```"
              }
            }
          ]
        }
      },
      "invocations": [
        {
          "executionSuccessful": true,
          "startTimeUtc": "2026-12-11T08:13:00.000Z",
          "endTimeUtc": "2026-12-11T08:21:40.000Z",
          "toolExecutionNotifications": []
        }
      ],
      "originalUriBaseIds": {
        "CRITERIA": { "uri": "review-criteria/", "uriBaseId": "%SRCROOT%" },
        "BEFORE": {
          "description": { "text": "main (a1b2c3d)" }
        },
        "AFTER": {
          "description": { "text": "feature/rename (e5f6a7b)" }
        }
      },
      "versionControlProvenance": [
        {
          "repositoryUri": "https://github.com/example/app.git",
          "revisionId": "e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4",
          "branch": "feature/rename",
          "mappedTo": { "uriBaseId": "AFTER" }
        }
      ],
      "columnKind": "utf16CodeUnits",
      "artifacts": [
        {
          "location": { "uri": "src/new%20name.c", "uriBaseId": "AFTER" },
          "roles": ["analysisTarget", "renamed"],
          "contents": { "text": "int count;\n" },
          "properties": {
            "reviewRun": {
              "previous": {
                "uri": "src/old.c",
                "uriBaseId": "BEFORE",
                "index": 2
              }
            }
          }
        },
        {
          "location": { "uri": "src/util.c", "uriBaseId": "AFTER" },
          "roles": ["analysisTarget", "modified"],
          "contents": { "text": "int b;\n" },
          "properties": {
            "reviewRun": {
              "previous": {
                "uri": "src/util.c",
                "uriBaseId": "BEFORE",
                "index": 3
              }
            }
          }
        },
        {
          "location": { "uri": "src/old.c", "uriBaseId": "BEFORE" },
          "contents": { "text": "int c;\n" }
        },
        {
          "location": { "uri": "src/util.c", "uriBaseId": "BEFORE" },
          "contents": { "text": "int a;\n" }
        },
        {
          "location": { "uri": "src/added.c", "uriBaseId": "AFTER" },
          "roles": ["analysisTarget", "added"]
        },
        {
          "location": { "uri": "src/gone.c", "uriBaseId": "BEFORE" },
          "roles": ["analysisTarget", "deleted"]
        }
      ],
      "results": [
        {
          "guid": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
          "ruleId": "naming",
          "ruleIndex": 0,
          "level": "warning",
          "message": { "text": "bは役割が読み取れない。" },
          "locations": [
            {
              "physicalLocation": {
                "artifactLocation": {
                  "uri": "src/util.c",
                  "uriBaseId": "AFTER",
                  "index": 1
                },
                "region": { "startLine": 1 }
              }
            }
          ],
          "suppressions": []
        }
      ],
      "properties": {
        "reviewRun": {
          "baseRevision": {
            "repositoryUri": "https://github.com/example/app.git",
            "revisionId": "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0",
            "branch": "main"
          }
        }
      }
    }
  ]
}
````

- `originalUriBaseIds`の`BEFORE`と`AFTER`は、比べた2つの状態。`CRITERIA`はパスのレビューと同じく観点フォルダ。`description.text`は人が読むための名前で(`main (a1b2c3d)`、`r1234`など)、省略できる
- コミットかリビジョンの状態は、レビューの間だけ一時フォルダに取り出すので、`uri`と`uriBaseId`を書かない(§3.4.3は、`originalUriBaseIds`の要素の`uri`を省くことを認める)。作業ツリーの状態だけ、`uri`にそのフォルダのワークスペースからの相対パスに`/`を付けたものを、`uriBaseId`に`%SRCROOT%`を書く。ワークスペースそのものは`./`
- 変更前(`BEFORE`)はGitのコミットかSVNのリビジョンで、そのリビジョンを`properties.reviewRun.baseRevision`に`repositoryUri`、`revisionId`、`branch`で書く。各項目の意味は`versionControlProvenance`と同じ。変更後のファイルの`roles`の`added`などは、このリビジョンの時点からの変化を表す(§3.24.6の基準の時点、baseline time)
- 変更後(`AFTER`)はコミットかリビジョンか作業ツリー。コミットかリビジョンなら、`versionControlProvenance`にそのリビジョンを1要素だけ書き、`AFTER`に`uri`を書かない。作業ツリーなら、`versionControlProvenance`を書かず、`AFTER`の`uri`にそのフォルダを書く
- `versionControlProvenance`は、SARIFではレビューしたファイルのリビジョンを表す(§3.14.13)。変更前は変更の種類を決める基準でレビューの対象ではないので、ここには書かない。`mappedTo.uriBaseId`は`AFTER`で、変更後の状態のフォルダがリポジトリのルートに当たる。`repositoryUri`はリポジトリの絶対URI、`revisionId`はコミットのIDやSVNのリビジョン番号、`branch`はブランチ名
- 全ての`artifacts`の`uriBaseId`は`BEFORE`か`AFTER`である
- 変更後のファイル(`AFTER`)の`roles`に、変更の種類を1つだけ書く。`added`は追加、`modified`は変更、`renamed`は名前の変更、`unmodified`は変更していないファイル。コピーしたファイルは、SARIFに`copied`が無いので`added`と`previous`で表す。変更前のファイル(`BEFORE`)には、削除したファイルの`analysisTarget`と`deleted`のほかは`roles`を書かない
- `properties.reviewRun.previous`は、変更前のファイルのある変更(`modified`、`renamed`、コピー)の全てで、変更前のファイルを`uri`と`uriBaseId`で指す。変更前のファイルのスナップショットがある時は、`index`でその`artifacts`の添字も指す。変更前の同じファイルは、コピーの元として複数の`previous`に現れてよい
- 書き手は、変更後のファイルに指摘が付いた変更だけをスナップショットに入れる。削除したファイルは入れない
- 変更の一覧(`changes.json`の`changes[]`)の全てを、レビューしたファイルとして`analysisTarget`の要素に書く。スナップショットのある変更はその変更後の要素が兼ね、スナップショットの無い変更は中身の無い要素にする。削除したファイルは、変更前(`BEFORE`)の中身の無い要素に`analysisTarget`と`deleted`を付けて書く
- 指摘は、変更後のファイル(`AFTER`)だけを指す。変更していないファイル(`unmodified`)を指すこともある。変更前のファイルは、差分として並べて見せるためだけに置く。読み手は、変更の種類のあるファイルは差分として、無いファイルは1つの文書として開く

## 開けない実行

読み手は、次のどれかに当たる実行を開かず、履歴ビューに理由を表示する。

- 書き手が書く項目が欠けているか、型が違う
- 指摘の`guid`が重なる
- 書き手の規則で書き直せない修正案がある
- `help.markdown`が、書き手の規則で観点ファイルの本文を入れたコードブロックになっていない
- `suppressions`が返信の状態と合わない
- 書いた人の名前か文が空白だけの返信や、エージェントが`not_planned`にした返信がある
- `index`が`artifacts`の範囲の外か、中身の無い要素を指す
- `artifacts[].location.uri`、作業ツリーの状態、観点フォルダの`uri`、観点ID(`rules[].id`)のどれかが、基準のフォルダの外を指す(`../`を含むパス、絶対パス、`\`を含むパス)

理由は`runs[0].results[0].ruleId: tool.driver.rulesにありません(other)`のように、誤りの場所をJSONのパスで示す。

スナップショットの行数を超える位置は、その指摘だけを「位置がファイルの外」と添えて先頭行に表示する。LLMが書いた位置は外れることがあるので、実行全体は拒まない。
