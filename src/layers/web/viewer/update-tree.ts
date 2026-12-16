import { focus, reveal } from "./focus.ts"
import { Editor, FileHeading, TreeItem } from "./refs.ts"
import { activateGithubFile, activateVscodeFile, fileIndexOf, setTreeFocus, toggleTreeFolder, treeMoveOf } from "./transitions.ts"
import { ViewerDef } from "./viewer-def.ts"

export const TREE_UPDATE = {
  PressedTreeKey: ViewerDef.update("PressedTreeKey", ($, { current, key }) => {
    const { page, skin } = $.model
    const move = treeMoveOf(skin, page, current, key)

    if (move === undefined) return $.model

    const focused = setTreeFocus(skin, page, move.focus)
    const next = move.toggle === undefined ? focused : toggleTreeFolder(skin, focused, move.toggle)
    const index = move.activate === undefined ? undefined : fileIndexOf(move.activate)

    if (index === undefined) return $.evolve({ page: next }).run(focus(TreeItem.at(move.focus)))

    return skin === "github"
      ? $.evolve({ page: activateGithubFile(next, index) }).run(reveal(FileHeading.at(index)), focus(FileHeading.at(index)))
      : $.evolve({ page: activateVscodeFile(next, index, true) }).run(focus(Editor.at(0)))
  }),
  ClickedTreeFolder: ViewerDef.update("ClickedTreeFolder", ($, { key }) =>
    $.evolve({ page: toggleTreeFolder($.model.skin, $.model.page, key) })
  ),
  ActivatedTreeFile: ViewerDef.update("ActivatedTreeFile", ($, { index, pinned }) =>
    $.model.skin === "github"
      ? $.evolve({ page: activateGithubFile($.model.page, index) }).run(reveal(FileHeading.at(index)), focus(FileHeading.at(index)))
      : $.evolve({ page: activateVscodeFile($.model.page, index, pinned) }).run(focus(Editor.at(0)))
  )
}
