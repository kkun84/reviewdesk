import { Cause, Effect, Exit, Match, Option, type Layer } from "effect"
import type { MissingApiToken, RecordError, ReplyError, ReviewBoardError } from "../../services/errors.ts"

const USAGE = `使い方:
  reviewdesk validate [--target <パス>...] [--diff <差分> --changes <変更一覧> [--before-dir <フォルダ>] [--after-dir <フォルダ>]] [--findings <指摘JSON>...] [--unfinished-criterion <観点ファイル>...]
  reviewdesk save (--target <パス>... | --diff <差分> --changes <変更一覧> [--before-dir <フォルダ>] [--after-dir <フォルダ>]) [--findings <指摘JSON>...] [--unfinished-criterion <観点ファイル>...] [--history <履歴フォルダ>] [--start-time <UTC日時>]
  reviewdesk findings --result <結果ファイル>
  reviewdesk reply --result <結果ファイル> --finding <指摘のguid> --author <エージェント名> [--state open|completed] --message <文>`

const EXIT_FAILED = 1
const EXIT_USAGE = 2

type CommandFailure = RecordError | ReviewBoardError | ReplyError | MissingApiToken

const explain = Match.type<CommandFailure>().pipe(
  Match.tagsExhaustive({
    NoWorkspaceFolder: () => "作業ディレクトリがありません",
    FileAccessFailed: (error) => `${error.path}を読み書きできません: ${error.detail}`,
    InvalidTarget: (error) => error.detail,
    InvalidFindings: (error) => ["誤りがあります。直してから、もう一度同じコマンドを実行してください:", ...error.errors].join("\n"),
    InvalidResultFile: (error) => `${error.file}を結果ファイルとして読み込めません: ${error.detail}`,
    ReplyRejected: (error) => `${error.file}に返信を書き込めません: ${error.detail}`,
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
