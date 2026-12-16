import { CopyTarget, ViewerMessage, type Message, type Texts } from "../kit.ts"
import { activeTab, type MenuKind, type VscodeState } from "./state.ts"

interface MenuEntry {
  readonly label: string
  readonly keybinding?: string
  readonly checked?: boolean
  readonly message: Message | undefined
}

export type MenuItem = MenuEntry | "separator"

const disabled = (label: string, keybinding: string): MenuEntry => ({ label, keybinding, message: undefined })

interface MenuContext {
  readonly texts: Texts
  readonly state: VscodeState
  readonly author: string
  readonly tab: string | null
}

const label = (text: string): string => text.replace(/ \(.*\)$/u, "")

const MENUS = {
  run: ({ texts }) => [
    { label: texts.copy, message: ViewerMessage.ClickedCopy({ target: CopyTarget.Result() }) },
    { label: texts.copyTable, message: ViewerMessage.ClickedCopy({ target: CopyTarget.Table() }) },
    "separator",
    { label: texts.openAnother, message: ViewerMessage.ClickedOpenAnother() }
  ],
  accounts: ({ texts, author }) => [
    {
      label: author.trim() === "" ? `${texts.author}...` : `${author.trim()} (Swarm Review)`,
      message: ViewerMessage.OpenedVscodeSettings()
    }
  ],
  manage: ({ texts }) => [{ label: texts.vscode.settingsItem, keybinding: "Ctrl+,", message: ViewerMessage.OpenedVscodeSettings() }],
  file: ({ texts, state, tab }) => [
    {
      label: texts.vscode.closeEditor,
      keybinding: "Ctrl+F4",
      message: tab === null ? undefined : ViewerMessage.ClosedVscodeTab({ group: state.group, tab })
    },
    { label: texts.vscode.closeAll, message: ViewerMessage.ClosedVscodeAll() }
  ],
  view: ({ texts, state }) => [
    {
      label: label(texts.vscode.toggleSideBar),
      keybinding: "Ctrl+B",
      checked: state.sidebar,
      message: ViewerMessage.ToggledVscodeSidebar()
    },
    { label: label(texts.vscode.togglePanel), keybinding: "Ctrl+J", checked: state.panel, message: ViewerMessage.ToggledVscodePanel() }
  ],
  go: ({ texts, state, tab }) => [
    {
      label: label(texts.vscode.back),
      keybinding: "Alt+LeftArrow",
      message: state.back.length === 0 ? undefined : ViewerMessage.NavigatedVscode({ direction: "back" })
    },
    {
      label: label(texts.vscode.forward),
      keybinding: "Alt+RightArrow",
      message: state.forward.length === 0 ? undefined : ViewerMessage.NavigatedVscode({ direction: "forward" })
    },
    "separator",
    { label: texts.vscode.goToFile, keybinding: "Ctrl+P", message: ViewerMessage.OpenedVscodeQuick({ mode: "file" }) },
    {
      label: texts.vscode.goToLine,
      keybinding: "Ctrl+G",
      message: tab?.startsWith("file-") === true ? ViewerMessage.OpenedVscodeQuick({ mode: "line" }) : undefined
    }
  ],
  edit: ({ texts }) => [
    disabled(texts.language === "ja" ? "元に戻す" : "Undo", "Ctrl+Z"),
    disabled(texts.language === "ja" ? "やり直し" : "Redo", "Ctrl+Y")
  ],
  selection: ({ texts }) => [disabled(texts.language === "ja" ? "すべて選択" : "Select All", "Ctrl+A")]
} satisfies { readonly [K in MenuKind]: (context: MenuContext) => ReadonlyArray<MenuItem> }

export const menuItems = (kind: MenuKind, texts: Texts, state: VscodeState, author: string): ReadonlyArray<MenuItem> =>
  MENUS[kind]({ texts, state, author, tab: activeTab(state) })

export const enabledCount = (items: ReadonlyArray<MenuItem>): number => items.filter((item) => item !== "separator").length
