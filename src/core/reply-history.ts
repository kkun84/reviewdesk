import { replyText, type Reply } from "./finding-response.ts"

export interface HistoryView {
  readonly open: boolean
  readonly time?: string | undefined
}

export const CLOSED_HISTORY: HistoryView = { open: false }

interface HistoryRow {
  readonly time: string
  readonly shown: boolean
  readonly view: HistoryView
}

export interface History {
  readonly open: boolean
  readonly toggled: HistoryView
  readonly editCount: number
  readonly rows: ReadonlyArray<HistoryRow>
  readonly pastTime: string | undefined
  readonly latestShown: HistoryView
  readonly text: string
}

export const historyOf = (reply: Reply, { open, time }: HistoryView): History => {
  const { versions = [] } = reply
  const latest = versions.at(-1)
  const past = versions.find((version) => version !== latest && version.time === time)
  const latestShown = { open }

  return {
    open,
    toggled: { open: !open, time },
    editCount: versions.length - 1,
    rows: versions
      .map((version) => ({
        time: version.time,
        shown: version === (past ?? latest),
        view: version === latest ? latestShown : { open, time: version.time }
      }))
      .toReversed(),
    pastTime: past?.time,
    latestShown,
    text: past?.text ?? replyText(reply)
  }
}
