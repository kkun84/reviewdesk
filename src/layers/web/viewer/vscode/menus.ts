import { CopyTarget, ViewerMessage, type Message, type Texts } from "../kit.ts"

interface MenuEntry {
  readonly label: string
  readonly message: Message
}

export type MenuItem = MenuEntry | "separator"

export const runMenu = (texts: Texts): ReadonlyArray<MenuItem> => [
  { label: texts.copy, message: ViewerMessage.ClickedCopy({ target: CopyTarget.Result() }) },
  { label: texts.copyTable, message: ViewerMessage.ClickedCopy({ target: CopyTarget.Table() }) },
  "separator",
  { label: texts.openAnother, message: ViewerMessage.ClickedOpenAnother() }
]

export const enabledCount = (items: ReadonlyArray<MenuItem>): number => items.filter((item) => item !== "separator").length
