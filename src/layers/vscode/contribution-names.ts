export const SCHEME = "reviewdesk"

export const COMMENT_CONTROLLER = "reviewdesk"

export const RUN_ROW = "run"

export const THREAD_MARKS = ["inWorkspace", "fixable", "criterion"] as const

export type ThreadMark = (typeof THREAD_MARKS)[number]
