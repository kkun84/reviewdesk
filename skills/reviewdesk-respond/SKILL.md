---
name: reviewdesk-respond
description: Reviewdeskのレビューの結果ファイル(.reviewdesk.sarif)の指摘のうち、対応を求めるものをソースコードで直し、指摘ごとに何をしたかを返信として結果ファイルに書き足す。利用者が/reviewdesk-respondを送った時だけ使う。
argument-hint: "[結果ファイル]"
disable-model-invocation: true
---

# reviewdesk-respond

結果ファイルは、ワークスペースの最上位のフォルダで動かす`sh <このスキルのフォルダ>/scripts/reviewdesk.sh`の`findings`と`reply`だけで読み書きし、直接は編集しない。WindowsのPowerShellでは`powershell -NoProfile -ExecutionPolicy Bypass -File <このスキルのフォルダ>/scripts/reviewdesk.ps1`を動かす。引数なしで動かすと、使い方が出る。出力はJSONで、`ok`が`false`なら`error`に従う。

利用者が結果ファイルを指定しなければ、履歴フォルダ(既定は`.review-history`)で最も新しい物を使い、どれを使うかを伝えてから始める。

直すのは、`requiresAction`が`true`の指摘と、`open`の`note`のうち利用者が返信か依頼で直すよう求めた物である。1件ごとに、1〜2文で返信する。

- 直した時は、何をどう直したかを書き、`--state completed`を付ける。利用者の返信に指定があれば従う。`fix`は候補なので、周りのコードと合うかを確かめ、違う直し方をしたら理由も書く
- 直さない時は、理由を書き、`--state`を付けない。直すと動きが大きく変わる、影響を確かめられない、利用者の判断が要る時は直さない
- `anchor`の`kind`が`outdated`か`deleted`の指摘と、今のコードに内容が残っていない指摘は、直さない。もう直っていても、分かったことを返信するだけで、`--state`は付けない

直す行は、`workspaceFile`の`anchor`の行である。`workspaceFile`が無い指摘は、`file`に当たる今のファイルを探し、指摘の内容が残っているかを確かめる。

コミットはしない。最後に、直した指摘、残した指摘とその理由、結果ファイルのパスを伝える。
