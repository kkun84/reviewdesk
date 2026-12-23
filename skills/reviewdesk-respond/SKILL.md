---
name: reviewdesk-respond
description: Reviewdeskのレビューの結果ファイル(.reviewdesk.sarif)の指摘のうち、対応を求めるものをソースコードで直し、指摘ごとに何をしたかを返信として結果ファイルに書き足す。利用者が/reviewdesk-respondを送った時だけ使う。
argument-hint: "[結果ファイル]"
disable-model-invocation: true
---

# reviewdesk-respond

結果ファイルの指摘を読み、直して、指摘ごとに何をしたかを返信として書き足す。結果ファイルは同梱のスクリプトだけで読み書きし、直接編集しない。

## スクリプト

このSKILL.mdと同じフォルダの`scripts/`にある。Linux、macOS、Git Bashでは`reviewdesk.sh`を、WindowsのPowerShellでは`reviewdesk.ps1`を使う。引数と出力はどちらも同じで、以下の例は`reviewdesk.sh`で書く。

```sh
sh <このスキルのフォルダ>/scripts/reviewdesk.sh findings --result <結果ファイル>
```

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File <このスキルのフォルダ>/scripts/reviewdesk.ps1 findings --result <結果ファイル>
```

- ワークスペースの最上位のフォルダを作業ディレクトリにして実行する
- 引数には全て`--名前`を付ける
- 出力はJSONである。終了コードは、成功が0、結果ファイルの読み書きの失敗か返信の拒否が1、引数の誤りが2である。`ok`が`false`なら、`error`に理由が入る

## 手順

### 結果ファイルを決める

利用者が指定した結果ファイルを使う。スクリプトが読み書きできるのは、ワークスペースの中の結果ファイルだけである。外にあるか、外を指すリンクを通る結果ファイルを指定されたら、ワークスペースの中に置いてもらう。指定が無ければ、履歴フォルダの中で最も新しい`.reviewdesk.sarif`か`.reviewdesk.json`を使い、どれを使うかを利用者に伝えてから始める。履歴フォルダは、既定では`.review-history`である。

### 指摘を読む

`findings`を実行する。

`findings`の出力は、`ok`が`true`なら次の値を持つ。

- `resultFile`: 読んだ結果ファイル
- `open`: 対応を求める指摘の件数
- `findings[]`: 指摘ごとの値
  - `guid`: 指摘のID。返信する時に使う
  - `file`: レビューした時のファイルのパス
  - `workspaceFile`: 直すファイルの、ワークスペースからのパス。変更後をリビジョンにした差分のレビューでは無い
  - `startLine`、`endLine`: レビューした時の、指摘の最初の行と最後の行
  - `criterion`: 指摘の観点ファイルのパス。観点を使わないレビューでは無い
  - `level`: 重大度。`error`、`warning`、`note`のどれか
  - `message`: 指摘の文
  - `fix`: 修正案。`lines`は、`startLine`から`endLine`までの行を置き換える行で、空の配列は行の削除を表す。無い指摘もある
  - `state`: 状態。`open`、`completed`、`not_planned`のどれか
  - `reason`: 予定なしとしてクローズした理由。状態が`not_planned`の時だけある
  - `requiresAction`: 対応を求める指摘か。`level`が`error`か`warning`で、状態が`open`の時に`true`
  - `anchor`: 今のファイルでの指摘の位置。`workspaceFile`のある指摘だけにある。`kind`は、指摘の行が変わっていなければ`current`、変わったか消えていれば`outdated`、ファイルが無ければ`deleted`。`current`なら、今の行も入る
  - `replies[]`: これまでの返信

### 直す指摘を選ぶ

次の指摘を直す。

- `requiresAction`が`true`の指摘
- `level`が`note`で状態が`open`の指摘のうち、利用者が返信か依頼の文で直すよう求めたもの

`anchor`の`kind`が`outdated`か`deleted`の指摘は直さない。今のコードを読み、もう直っている、別の所へ移ったなど、分かったことを状態を変えずに返信する。

### 直して返信する

- 直す行は、`workspaceFile`の`anchor`の行である。`workspaceFile`が無い指摘は、`file`に当たる今のファイルをワークスペースから探し、指摘の内容が残っていることを確かめてから直す
- 利用者の返信に直し方の指定があれば、それに従う
- `fix`は候補である。周りのコードを読んで、正しい直し方かを確かめてから使う。違う直し方をしたら、その理由も返信に書く

指摘ごとに、次のどちらかで`reply`を実行する。`reply`は、前の`reply`が終わってから1件ずつ実行する。同じ結果ファイルに同時に実行すると、`ok`が`true`でも返信が消えることがある。

- 直した時は、何をどう直したかを1〜2文で書き、`--state completed`を付ける
- 直さなかった時は、その理由を書き、`--state`を付けない。直すと動きが大きく変わる、影響の範囲を確かめられない、利用者の判断が要る、今のコードに指摘の内容が無い時が、これに当たる

```sh
sh <このスキルのフォルダ>/scripts/reviewdesk.sh reply --result <結果ファイル> --finding <guid> --author <このエージェントの名前> --state completed --message <何をしたか>
sh <このスキルのフォルダ>/scripts/reviewdesk.sh reply --result <結果ファイル> --finding <guid> --author <このエージェントの名前> --message <直さなかった理由>
```

予定なしとしてクローズすると決めるのは利用者だけなので、`--state not_planned`は拒否される。

`reply`の出力は、`ok`が`true`なら次の値を持つ。

- `resultFile`: 書き足した結果ファイル
- `open`: 返信した後の、対応を求める指摘の件数
- `guid`: 返信した指摘のID
- `reply`: 書いた返信
  - `id`: 返信のID
  - `timeUtc`: 書いた日時
  - `author`: 書いたエージェント
  - `message`: 返信の文
  - `state`: 返信で変えた後の状態。状態を変えた返信だけにある

### 終える

コミットはしない。直した指摘、残した指摘とその理由、結果ファイルのパスを利用者に伝える。
