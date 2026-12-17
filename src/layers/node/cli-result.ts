import { isAbsolute, relative } from "node:path"
import { Cause, Effect, Exit, Match, Option, type Layer } from "effect"
import type { BeginError, CheckError, FinishError, MissingApiToken, ReplyError, ReviewBoardError } from "../../services/errors.ts"

const USAGE = `使い方:
  swarm-review.mjs begin --criteria <観点フォルダ> [--history <履歴フォルダ>] <ファイルかフォルダ...>
  swarm-review.mjs begin --criteria <観点フォルダ> [--history <履歴フォルダ>] --diff
  swarm-review.mjs check <作業フォルダか指摘ファイル>
  swarm-review.mjs finish [--partial] <作業フォルダ>
  swarm-review.mjs findings <結果ファイル>
  swarm-review.mjs table --output <CSVファイル> <結果ファイル>
  swarm-review.mjs reply --finding <指摘のguid> --author <名前> [--agent] [--state open|completed|not_planned] --message <文> <結果ファイル>
  swarm-review.mjs review-board --server <Review BoardのURL> --review-request <レビュー依頼の番号> <結果ファイル>`

const EXIT_FAILED = 1
const EXIT_USAGE = 2

type CommandFailure = BeginError | CheckError | FinishError | ReviewBoardError | ReplyError | MissingApiToken

const explain = Match.type<CommandFailure>().pipe(
  Match.tagsExhaustive({
    NoWorkspaceFolder: () => "作業ディレクトリがありません",
    FileAccessFailed: (error) => `${error.path}を読み書きできません: ${error.detail}`,
    NoCriteria: (error) => `${error.folder}に観点ファイル(*.md)がありません。--criteriaで観点のフォルダを指定してください`,
    InvalidCriteria: (error) => ["観点ファイルに誤りがあります。直してからもう一度beginを実行してください:", ...error.errors].join("\n"),
    InvalidTarget: (error) => error.detail,
    InvalidManifest: (error) =>
      `${error.workDirectory}の作業状態を読めません。beginが出力したworkDirectoryを指定してください: ${error.detail}`,
    InvalidFindings: (error) =>
      [
        "誤りがあります。直してから、もう一度同じコマンドを実行してください:",
        ...error.errors,
        ...(error.missing.length === 0 ? [] : [`指摘ファイルが無い観点もあります: ${error.missing.join(", ")}`])
      ].join("\n"),
    UnknownFindingsFile: (error) => `${error.findings}は、${error.workDirectory}のどの観点の指摘ファイルでもありません`,
    MissingFindings: (error) =>
      `指摘ファイルが無い観点があります。その観点のレビューを終えるか、--partialで未完了として保存してください: ${error.criteria.join(", ")}`,
    InvalidResultFile: (error) => `${error.file}を結果ファイルとして読めません: ${error.detail}`,
    ReplyRejected: (error) => `${error.file}に返信を書けません: ${error.detail}`,
    MissingReplyText: (error) =>
      error.notPlanned ? "--messageに予定なしとしてクローズする理由を書いてください" : "--messageに返信の文を書いてください",
    ReviewBoardRequestFailed: (error) => `Review Boardへの${error.request}が失敗しました: ${error.detail}`,
    DraftReviewExists: (error) =>
      `レビュー依頼${error.reviewRequest}に、APIトークンのユーザーによる下書きレビューがあるため、投稿しませんでした。下書きを公開するか破棄してから、もう一度実行してください`,
    NotPostable: (error) => ["Review Boardに投稿できないため、処理を中断しました:", ...error.errors].join("\n"),
    MissingApiToken: (error) => `環境変数${error.variable}に、Review BoardのAPIトークンを設定してください`
  })
)

interface Failure {
  readonly ok: false
  readonly error: string
}

export interface CliResult<O> {
  readonly exitCode: number
  readonly output: O | Failure
}

export const usage = <O>(detail: string): Promise<CliResult<O>> =>
  Promise.resolve({ exitCode: EXIT_USAGE, output: { ok: false, error: `${detail}\n${USAGE}` } })

export const run = async <A, O, R>(
  effect: Effect.Effect<A, CommandFailure, R>,
  layer: Layer.Layer<R>,
  render: (value: A) => O
): Promise<CliResult<O>> => {
  const exit = await Effect.runPromiseExit(effect.pipe(Effect.provide(layer)))

  if (Exit.isSuccess(exit)) {
    return { exitCode: 0, output: render(exit.value) }
  }

  const failure = Cause.findErrorOption(exit.cause)

  return { exitCode: EXIT_FAILED, output: { ok: false, error: Option.isSome(failure) ? explain(failure.value) : Cause.pretty(exit.cause) } }
}

export const fromCwd = (cwd: string, path: string): string => (isAbsolute(path) ? relative(cwd, path) : path)
