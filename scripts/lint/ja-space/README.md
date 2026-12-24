# ja-space

日本語と英数字の間に半角スペースを入れていないかを検査します。スペースの見た目はレンダラーが決めるので、原文には入れません。

- 対象: Markdown、JSON、HTMLの文と属性の値、コメントを持つ形式(TypeScript、JavaScript、JSONC、CSS、YAML、シェル、Python、PowerShell)のコメント
- 実行: `node scripts/lint/ja-space/cli.ts`(`--fix`で自動修正)
- 実装: [rule.ts](./rule.ts)、[cli.ts](./cli.ts)。コメントは、`no-suppress`と共有する[comments.ts](../shared/comments.ts)で取り出します

検査しない所(コードブロック、インラインコード、URLなど)を、長さを変えずに空の文字で埋めてから、和文と英数字の間の空白を1つの正規表現で探します。

## 経緯

- TypeScriptの文字列リテラルとテンプレートリテラルの中身は検査しないようにしました。pre-commitの`--fix`が、テストデータの`"会議 2024 メモ"`を書き換えてテストを壊したためです。文字列はデータであり、表記の規則を適用する対象ではありません。`${}`の中のコメントは検査します。
- 検査しない所を1文字ずつ読んで求める実装をやめ、TypeScriptとJavaScriptのコメントは`oxc-parser`で、他は正規表現で求めるように作り直しました。前の実装は800行近くあり、HTMLでは`</style>`の後ろを最後まで検査していませんでした。
