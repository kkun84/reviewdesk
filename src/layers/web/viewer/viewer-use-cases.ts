import type { UseCaseId } from "../../../core/use-cases.ts"
import { FilePurpose } from "./viewer-files.ts"
import { CopyTarget, ViewerMessage } from "./viewer-model.ts"

type ViewerMessage = typeof ViewerMessage.Type

const useCase = (id: UseCaseId) => (): UseCaseId => id

const copyUseCase = (target: typeof CopyTarget.Type): UseCaseId =>
  CopyTarget.match(target, { Result: useCase("run.share"), Table: useCase("findings.export-table"), Fix: useCase("fix.apply") })

const OPEN_RUN = useCase("run.open")

const RESPOND = useCase("finding.respond")

const fileUseCase = ({ purpose }: { readonly purpose: typeof FilePurpose.Type }): UseCaseId =>
  purpose === "open" ? "run.open" : "run.import-replies"

export const viewerUseCase = (message: ViewerMessage): UseCaseId =>
  ViewerMessage.match(message, {
    ChoseFiles: fileUseCase,
    ReadFile: fileUseCase,
    FailedReadFile: fileUseCase,
    ClickedDownload: useCase("run.share"),
    UpdatedPaste: OPEN_RUN,
    SubmittedPaste: OPEN_RUN,
    ClickedReadClipboard: OPEN_RUN,
    ReadClipboard: OPEN_RUN,
    FailedReadClipboard: OPEN_RUN,
    ClickedDiscard: OPEN_RUN,
    ClickedKeep: OPEN_RUN,
    SelectedFile: useCase("snapshot.open"),
    ToggledFold: useCase("snapshot.open"),
    UpdatedAuthor: RESPOND,
    ClickedEnterAuthor: RESPOND,
    ChangedHistory: useCase("finding.view-history"),
    UpdatedReply: RESPOND,
    ClickedRespond: RESPOND,
    Stamped: RESPOND,
    ClickedCopy: ({ target }) => copyUseCase(target),
    Copied: ({ target }) => copyUseCase(target),
    FailedCopy: ({ target }) => copyUseCase(target),
    ExpiredCopyNotice: useCase("run.share")
  })
