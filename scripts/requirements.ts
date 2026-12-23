import type { UseCaseId } from "../src/core/use-cases.ts"

export type RequirementCategory = "need" | "functional" | "non-functional"

export type Verification =
  | { readonly kind: "type"; readonly module: string }
  | { readonly kind: "lint"; readonly source: "architecture" | "oxlint" | "custom"; readonly rule: string }
  | { readonly kind: "test"; readonly file: string }
  | { readonly kind: "e2e"; readonly file: string }
  | { readonly kind: "unverified"; readonly reason: string }
  | { readonly kind: "validation-only"; readonly doc: string; readonly heading: string }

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

const DESIGN = "docs/design.md"

const purpose = { kind: "validation-only", doc: DESIGN, heading: "## 目的" } as const

const rejected = { kind: "validation-only", doc: DESIGN, heading: "## 採用しなかったもの" } as const

export const REQUIREMENTS = [
  {
    id: "NEED-PARALLEL-REVIEW",
    category: "need",
    statement: "レビュー観点のMarkdownを多数使うコードレビューを、観点ごとのサブエージェントで並列に行いたい",
    verifications: [purpose]
  },
  {
    id: "NEED-PERSIST-REVIEW",
    category: "need",
    statement: "レビュー結果を、実行1回につき1つのファイルとして履歴に保存し、後から読み取り専用で見たい",
    verifications: [purpose]
  },
  {
    id: "NEED-STABLE-VIEW",
    category: "need",
    statement: "元のファイルを編集しても、位置ずれなくレビュー時点の指摘を見たい",
    verifications: [purpose]
  },
  {
    id: "NEED-RESPOND",
    category: "need",
    statement: "対応を求める指摘への対応と、何をしたかの記録を、エージェントに任せたい",
    verifications: [purpose]
  },
  {
    id: "NEED-HUMAN-DISMISSES",
    category: "need",
    statement: "指摘を予定なしとしてクローズすると決めるのは、利用者だけにしたい",
    verifications: [purpose]
  },
  {
    id: "NEED-PR-COMMENTS",
    category: "need",
    statement: "GitHubのプルリクエストで、変更された行へのレビューコメントとして指摘を受け取りたい",
    verifications: [purpose]
  },
  {
    id: "NEED-REVIEW-BOARD",
    category: "need",
    statement: "SVNとReview Boardを使う人も、プルリクエストと同じ形で指摘を受け取りたい",
    verifications: [purpose]
  },
  {
    id: "NEED-NO-LANGUAGE-MODEL-API",
    category: "need",
    statement: "拡張機能はLanguage Model APIを使わず、特定のモデルやエージェント製品に依存したくない",
    verifications: [purpose]
  },
  {
    id: "NEED-MECHANICAL-RULES",
    category: "need",
    statement: "規約は、文書に書く前に、型、lint、境界検査、テストで守らせたい",
    verifications: [purpose]
  },
  {
    id: "NEED-READABLE-FORMAT",
    category: "need",
    statement: "結果の形式は、標準のSARIFで、中身をテキストエディタで確かめられるものにしたい",
    verifications: [rejected]
  },
  {
    id: "FUNC-REVIEW-RUN",
    category: "functional",
    statement: "beginからcheckとfinish(--partialを含む)で、レビュー結果を作業フォルダを経て結果ファイルにまとめる",
    useCases: ["review.run"],
    verifications: [
      { kind: "test", file: "src/services/run-lifecycle-contract.test.ts" },
      { kind: "test", file: "src/services/begin-run.test.ts" },
      { kind: "test", file: "src/services/finish-run.test.ts" },
      { kind: "test", file: "src/layers/node/cli-contract.test.ts" },
      { kind: "test", file: "scripts/cli-contract.test.ts" }
    ]
  },
  {
    id: "FUNC-POST-PR",
    category: "functional",
    statement: "プルリクエストの変更をスキルでレビューし、変更された行へレビューコメントとして投稿する",
    useCases: ["review.post-pull-request"],
    verifications: [
      { kind: "test", file: "scripts/use-cases.test.ts" },
      {
        kind: "unverified",
        reason: "action.ymlをActionsで動かして投稿まで確かめるテストは無い。ステップ名とユースケースの対応だけを確かめている"
      }
    ]
  },
  {
    id: "FUNC-POST-REVIEW-BOARD",
    category: "functional",
    statement: "差分のレビューの指摘を、Review Boardのレビュー依頼に、全件か1件も付けないかのどちらかで投稿する",
    useCases: ["review.post-review-board"],
    verifications: [
      { kind: "test", file: "src/services/review-board-contract.test.ts" },
      { kind: "test", file: "src/services/review-board.test.ts" },
      { kind: "test", file: "src/layers/node/cli-review-board.test.ts" }
    ]
  },
  {
    id: "FUNC-FINDINGS-LIST",
    category: "functional",
    statement: "結果ファイルの指摘と状態と返信を、エージェントが読める形で一覧にする",
    useCases: ["findings.list"],
    verifications: [
      { kind: "test", file: "src/layers/node/cli-contract.test.ts" },
      { kind: "test", file: "src/services/result-file.test.ts" }
    ]
  },
  {
    id: "FUNC-EXPORT-TABLE",
    category: "functional",
    statement: "指摘の一覧を、表計算ソフトで開けるCSVに書き出す",
    useCases: ["findings.export-table"],
    verifications: [
      { kind: "test", file: "src/core/finding-table.test.ts" },
      { kind: "test", file: "src/layers/web/viewer/viewer-table.test.ts" },
      { kind: "test", file: "src/layers/node/cli.test.ts" }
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
      {
        kind: "unverified",
        reason:
          "エクスプローラーで表示(run.reveal)は、OSのウィンドウを起動する操作を確かめていない。E2Eはメニューに出ることだけを確かめている"
      }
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
    statement: "拡張機能は外と通信しない。通信するのは書き出しスクリプトのreview-boardだけで、HTTPは1か所にまとめる",
    verifications: [
      { kind: "lint", source: "architecture", rule: "ARCH-NETWORK-001" },
      { kind: "lint", source: "architecture", rule: "ARCH-NETWORK-002" },
      { kind: "lint", source: "oxlint", rule: "no-restricted-globals" }
    ]
  },
  {
    id: "NFR-SEC-PATH",
    category: "non-functional",
    statement: "レビューの対象と結果のパスは、ワークスペース内の相対パスに限り、書き込むのは作業フォルダと履歴フォルダ内だけにする",
    verifications: [
      { kind: "type", module: "src/core/paths.ts" },
      { kind: "test", file: "src/core/paths.test.ts" },
      { kind: "test", file: "src/services/begin-run.test.ts" },
      { kind: "test", file: "src/services/run-lifecycle-contract.test.ts" }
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
    verifications: [{ kind: "test", file: "scripts/l10n.test.ts" }]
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
      { kind: "lint", source: "architecture", rule: "ARCH-LAYER-001" },
      { kind: "lint", source: "architecture", rule: "ARCH-LAYER-002" },
      { kind: "lint", source: "architecture", rule: "ARCH-LAYER-003" },
      { kind: "lint", source: "architecture", rule: "ARCH-EXTERNAL-001" }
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
    verifications: [{ kind: "unverified", reason: "実ブラウザで開くE2Eは無い。HtmlSceneのテストで、画面の部品と操作を確かめている" }]
  },
  {
    id: "NFR-A11Y-VIEWER",
    category: "non-functional",
    statement: "HTMLのビューアは、コントラスト比4.5以上、ARIAの属性、キーボード操作を満たす",
    verifications: [
      { kind: "unverified", reason: "アクセシビリティの自動検査は無い。ARIAの属性の一部をHtmlSceneのテストで確かめているだけ" }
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
      { kind: "test", file: "src/services/result-file-concurrency.test.ts" },
      {
        kind: "unverified",
        reason:
          "拡張機能のwriteFileによるその場の書き換えと、FileSystemWatcherの読み直しが、実際のエディタで競合する場合は確かめていない。E2Eは1つずつ書いている"
      }
    ]
  }
] as const satisfies ReadonlyArray<Requirement>
