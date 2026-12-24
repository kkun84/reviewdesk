import type { UseCaseId } from "../src/core/use-cases.ts"

export type RequirementCategory = "need" | "functional" | "non-functional"

export type Verification =
  | { readonly kind: "type"; readonly module: string }
  | { readonly kind: "lint"; readonly source: "architecture" | "fallow" | "custom"; readonly rule: string }
  | { readonly kind: "lint"; readonly source: "oxlint"; readonly rule: string; readonly files: string }
  | { readonly kind: "test"; readonly file: string }
  | { readonly kind: "e2e"; readonly file: string }
  | { readonly kind: "unverified"; readonly reason: string }
  | { readonly kind: "validation-only" }

type Verifications = readonly [Verification, ...Array<Verification>]

interface Described {
  readonly statement: string
  readonly verifications: Verifications
}

export type Requirement =
  | (Described & { readonly category: "need"; readonly id: `NEED-${string}` })
  | (Described & {
      readonly category: "functional"
      readonly id: `FUNC-${string}`
      readonly useCases: readonly [UseCaseId, ...Array<UseCaseId>]
    })
  | (Described & { readonly category: "non-functional"; readonly id: `NFR-${string}` })

export const ID_PREFIX = {
  need: "NEED-",
  functional: "FUNC-",
  "non-functional": "NFR-"
} as const satisfies Readonly<Record<RequirementCategory, string>>

const byOwner = { kind: "validation-only" } as const

export const REQUIREMENTS = [
  {
    id: "NEED-PARALLEL-REVIEW",
    category: "need",
    statement: "レビュー観点のMarkdownを多数使うコードレビューを、観点ごとのサブエージェントで並列に行いたい",
    verifications: [byOwner]
  },
  {
    id: "NEED-PERSIST-REVIEW",
    category: "need",
    statement: "レビュー結果を、実行1回につき1つのファイルとして履歴に保存し、後から読み取り専用で見たい",
    verifications: [byOwner]
  },
  {
    id: "NEED-STABLE-VIEW",
    category: "need",
    statement: "元のファイルを編集しても、位置ずれなくレビュー時点の指摘を見たい",
    verifications: [byOwner]
  },
  {
    id: "NEED-RESPOND",
    category: "need",
    statement: "対応を求める指摘への対応と、何をしたかの記録を、エージェントに任せたい",
    verifications: [byOwner]
  },
  {
    id: "NEED-HUMAN-DISMISSES",
    category: "need",
    statement: "指摘を予定なしとしてクローズすると決めるのは、利用者だけにしたい",
    verifications: [byOwner]
  },
  {
    id: "NEED-PR-COMMENTS",
    category: "need",
    statement: "GitHubのプルリクエストで、変更された行へのレビューコメントとして指摘を受け取りたい",
    verifications: [byOwner]
  },
  {
    id: "NEED-NO-LANGUAGE-MODEL-API",
    category: "need",
    statement: "拡張機能はLanguage Model APIを使わず、特定のモデルやエージェント製品に依存したくない",
    verifications: [byOwner, { kind: "lint", source: "oxlint", rule: "reviewdesk/no-language-model-api", files: "src/layers/**" }]
  },
  {
    id: "NEED-MECHANICAL-RULES",
    category: "need",
    statement: "規約は、文書に書く前に、型、lint、境界検査、テストで守らせたい",
    verifications: [byOwner]
  },
  {
    id: "NEED-READABLE-FORMAT",
    category: "need",
    statement: "結果の形式は、標準のSARIFで、中身をテキストエディタで確かめられるものにしたい",
    verifications: [byOwner]
  },
  {
    id: "FUNC-REVIEW-RUN",
    category: "functional",
    statement: "validateとsaveで、指摘JSONと差分を検証してスナップショット付きの結果ファイルに保存する",
    useCases: ["review.run"],
    verifications: [
      { kind: "test", file: "src/services/record-run.test.ts" },
      { kind: "test", file: "src/layers/node/cli-contract.test.ts" },
      { kind: "test", file: "scripts/cli-contract.test.ts" },
      { kind: "test", file: "scripts/runtimes-contract.test.ts" }
    ]
  },
  {
    id: "FUNC-POST-PR",
    category: "functional",
    statement: "プルリクエストの変更をスキルでレビューし、変更された行へレビューコメントとして投稿する",
    useCases: ["review.post-pull-request"],
    verifications: [
      { kind: "test", file: "scripts/use-cases.test.ts" },
      { kind: "test", file: "scripts/action.test.ts" },
      {
        kind: "unverified",
        reason: "action.ymlをActionsで動かして投稿まで確かめるテストは無い。レビューのステップを、偽のCopilot CLIで動かしているだけ"
      }
    ]
  },
  {
    id: "FUNC-FINDINGS-LIST",
    category: "functional",
    statement: "結果ファイルの指摘と状態と返信を、エージェントが読める形で一覧にする",
    useCases: ["findings.list"],
    verifications: [
      { kind: "test", file: "src/layers/node/cli-contract.test.ts" },
      { kind: "test", file: "src/services/finding-list.test.ts" },
      { kind: "test", file: "scripts/runtimes-contract.test.ts" }
    ]
  },
  {
    id: "FUNC-EXPORT-TABLE",
    category: "functional",
    statement: "指摘の一覧を、表計算ソフトに貼り付けられるタブ区切りの表にする",
    useCases: ["findings.export-table"],
    verifications: [
      { kind: "test", file: "src/core/finding-table.test.ts" },
      { kind: "test", file: "src/layers/web/viewer/viewer-table.test.ts" }
    ]
  },
  {
    id: "FUNC-RESPOND",
    category: "functional",
    statement: "指摘に、状態と書いた人に応じて許される対応だけを、返信として書き足す",
    useCases: ["finding.respond"],
    verifications: [
      { kind: "type", module: "src/core/finding-response.ts" },
      { kind: "test", file: "src/services/finding-response-contract.test.ts" },
      { kind: "test", file: "src/layers/web/viewer/viewer-response-contract.test.ts" },
      { kind: "test", file: "scripts/runtimes-contract.test.ts" },
      { kind: "test", file: "scripts/use-cases.test.ts" },
      { kind: "e2e", file: "e2e/respond.spec.ts" }
    ]
  },
  {
    id: "FUNC-RUN-VIEW",
    category: "functional",
    statement: "履歴から実行を開き、レビュー時点のコードと観点ファイルを、指摘とともに読み取り専用で見る",
    useCases: ["run.open", "snapshot.open", "criterion.open"],
    verifications: [
      { kind: "e2e", file: "e2e/history.spec.ts" },
      { kind: "test", file: "src/layers/web/viewer/viewer-overview.test.ts" },
      { kind: "test", file: "src/layers/web/viewer/viewer-files.test.ts" }
    ]
  },
  {
    id: "FUNC-WORKSPACE-FILE",
    category: "functional",
    statement: "指摘がある箇所を、ワークスペース内の現在のファイルの、ずれた先の行で開く",
    useCases: ["workspace-file.open"],
    verifications: [
      { kind: "e2e", file: "e2e/outdated.spec.ts" },
      { kind: "test", file: "src/core/anchor.test.ts" }
    ]
  },
  {
    id: "FUNC-RUN-SHARE",
    category: "functional",
    statement: "実行の結果をクリップボードかファイルで渡し、書き足された返信を取り込む",
    useCases: ["run.share", "run.import-replies"],
    verifications: [
      { kind: "e2e", file: "e2e/respond.spec.ts" },
      { kind: "test", file: "src/core/replies.test.ts" },
      { kind: "test", file: "src/layers/web/viewer/viewer-copy.test.ts" },
      { kind: "test", file: "src/layers/web/viewer/viewer-files.test.ts" }
    ]
  },
  {
    id: "FUNC-RUN-MANAGE",
    category: "functional",
    statement: "実行をエクスプローラーで示し、ごみ箱に移して消す",
    useCases: ["run.reveal", "run.delete"],
    verifications: [
      { kind: "e2e", file: "e2e/history.spec.ts" },
      { kind: "e2e", file: "e2e/respond.spec.ts" }
    ]
  },
  {
    id: "FUNC-FIX-APPLY",
    category: "functional",
    statement: "指摘の修正案を、今のファイルの指摘の行に、保存せずに適用する",
    useCases: ["fix.apply"],
    verifications: [
      { kind: "e2e", file: "e2e/fix.spec.ts" },
      { kind: "test", file: "src/core/fix.test.ts" }
    ]
  },
  {
    id: "FUNC-SETTINGS",
    category: "functional",
    statement: "この拡張機能の設定だけを、履歴ビューから開く",
    useCases: ["settings.open"],
    verifications: [{ kind: "e2e", file: "e2e/history.spec.ts" }]
  },
  {
    id: "NFR-SEC-NETWORK",
    category: "non-functional",
    statement: "拡張機能も書き出しスクリプトも、外と通信しない",
    verifications: [
      { kind: "lint", source: "architecture", rule: "ARCH-NETWORK-001" },
      { kind: "lint", source: "oxlint", rule: "no-restricted-globals", files: "src/**" },
      { kind: "test", file: "scripts/runtimes.test.ts" }
    ]
  },
  {
    id: "NFR-SEC-PATH",
    category: "non-functional",
    statement:
      "レビューの対象と結果のパスは、ワークスペース内の相対パスに限り、リンクをたどった先もワークスペースの中に限る。書き込むのは履歴フォルダの中と、返信する結果ファイルだけにする",
    verifications: [
      { kind: "type", module: "src/core/paths.ts" },
      { kind: "test", file: "src/core/paths.test.ts" },
      { kind: "test", file: "src/services/record-run.test.ts" },
      { kind: "test", file: "scripts/runtimes-contract.test.ts" }
    ]
  },
  {
    id: "NFR-SUP-PNPM-POLICY",
    category: "non-functional",
    statement: "依存関係のバージョンを完全に固定し、pnpmの供給網対策を緩めない",
    verifications: [
      { kind: "lint", source: "custom", rule: "pnpm-policy" },
      { kind: "test", file: "scripts/lint/pnpm-policy/rule.test.ts" }
    ]
  },
  {
    id: "NFR-SIZE-BUNDLE",
    category: "non-functional",
    statement: "拡張機能とHTMLのビューアのビルド成果物は、決めたバイト数の上限に収める",
    verifications: [{ kind: "test", file: "scripts/budget.ts" }]
  },
  {
    id: "NFR-SIZE-VSIX",
    category: "non-functional",
    statement: ".vsixに入るのは決めたファイルだけにする",
    verifications: [{ kind: "test", file: "scripts/check-vsix.ts" }]
  },
  {
    id: "NFR-L10N-COMPLETE",
    category: "non-functional",
    statement: "拡張機能の文言に、過不足なく翻訳がある",
    verifications: [
      { kind: "test", file: "scripts/l10n.test.ts" },
      { kind: "lint", source: "oxlint", rule: "reviewdesk/no-untranslated-text", files: "src/layers/vscode/**" }
    ]
  },
  {
    id: "NFR-L10N-PALETTE",
    category: "non-functional",
    statement: "拡張機能のコマンドをコマンドパレットに一切出さず、キーボードショートカットも割り当てない",
    verifications: [{ kind: "test", file: "scripts/command-palette.test.ts" }]
  },
  {
    id: "NFR-MAINT-LAYERS",
    category: "non-functional",
    statement: "層の向きを守り、coreはVS CodeとNode.jsの組み込みモジュールと、effect以外の外部パッケージを使わない",
    verifications: [
      { kind: "lint", source: "oxlint", rule: "no-restricted-imports", files: "src/core/**" },
      { kind: "lint", source: "oxlint", rule: "no-restricted-imports", files: "src/services/**" },
      { kind: "lint", source: "oxlint", rule: "no-restricted-imports", files: "src/layers/web/**" },
      { kind: "lint", source: "fallow", rule: "boundaries" }
    ]
  },
  {
    id: "NFR-REL-ERRORS-AS-VALUES",
    category: "non-functional",
    statement: "coreとservicesは、throwとtryを使わず、失敗を値で返す",
    verifications: [
      { kind: "lint", source: "custom", rule: "errors-as-values" },
      { kind: "lint", source: "custom", rule: "require-catch-binding" }
    ]
  },
  {
    id: "NFR-COMPAT-OS",
    category: "non-functional",
    statement: "WindowsとLinuxの両方で、pnpm checkの全ての検査を動かす",
    verifications: [{ kind: "test", file: "scripts/ci-steps.test.ts" }]
  },
  {
    id: "NFR-COMPAT-BROWSER",
    category: "non-functional",
    statement: "HTMLのビューアは、実際のブラウザで動く",
    verifications: [
      { kind: "e2e", file: "e2e/viewer.spec.ts" },
      { kind: "unverified", reason: "E2Eで開くのは、VS Codeに入っているChromiumだけ。FirefoxとSafariでは確かめていない" }
    ]
  },
  {
    id: "NFR-A11Y-VIEWER",
    category: "non-functional",
    statement: "HTMLのビューアは、コントラスト比4.5以上、ARIAの属性、キーボード操作を満たす",
    verifications: [
      { kind: "e2e", file: "e2e/viewer.spec.ts" },
      { kind: "test", file: "src/layers/web/viewer/viewer-focus.test.ts" },
      { kind: "test", file: "src/layers/web/viewer/viewer.test.ts" },
      {
        kind: "unverified",
        reason:
          "キーボードだけで全ての操作ができることと、スクリーンリーダーでの読み上げは確かめていない。ARIAの属性は、テストのある部品だけを確かめている"
      }
    ]
  },
  {
    id: "NFR-PERF-LIMITS",
    category: "non-functional",
    statement: "大きなファイルと大量の指摘でも、結果の読み込みと表示を、決めた時間に収める",
    verifications: [
      { kind: "test", file: "src/core/performance-contract.test.ts" },
      { kind: "test", file: "src/core/line-match.test.ts" }
    ]
  },
  {
    id: "NFR-CONC-FILES",
    category: "non-functional",
    statement: "結果ファイルの監視と、返信の書き込みが同時に起きても、結果ファイルを壊さない",
    verifications: [
      { kind: "test", file: "src/layers/node/file-store-concurrency.test.ts" },
      { kind: "test", file: "src/services/run-store.test.ts" },
      { kind: "test", file: "src/services/run-store-replies.test.ts" },
      { kind: "test", file: "src/services/result-file-other-process.test.ts" },
      { kind: "test", file: "scripts/runtimes-reply-lock.test.ts" },
      {
        kind: "unverified",
        reason:
          "拡張機能の返信と取り込みは、vscode.workspace.fsに排他の手段が無いので、書き出しスクリプトの排他に入らない。書く直前に読み直して合わせるが、読み直しと書き込みの間に他のプロセスが書いた返信は失う可能性がある。writeFileによるその場の書き換えと、FileSystemWatcherの読み直しが、実際のエディタで競合する場合も確かめていない。E2Eは1つずつ書いている"
      }
    ]
  },
  {
    id: "NFR-CONC-PROCESSES",
    category: "non-functional",
    statement: "書き出しスクリプトのreplyを、別々のプロセスから同時に動かしても、成功と返した返信を失わない",
    verifications: [
      { kind: "test", file: "scripts/runtimes-reply-lock.test.ts" },
      {
        kind: "unverified",
        reason: "排他に使うflockに対応しないファイルシステムと、macOSのPowerShellでは確かめていない"
      }
    ]
  }
] as const satisfies ReadonlyArray<Requirement>
