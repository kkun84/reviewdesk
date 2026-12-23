import { afterEach, describe, expect, it } from "vitest"
import { fakeReviewBoard, HISTORY, inWorkspace, releaseFakes, REVIEW_BOARD_RESULT, SERVER } from "./cli-scenarios.ts"

afterEach(releaseFakes)

describe("mainのreview-board", () => {
  it("APIトークンで認証し、指摘をフォームで送ってレビューを公開する", () =>
    inWorkspace(async (workspace) => {
      await workspace.write({ [HISTORY]: REVIEW_BOARD_RESULT })
      const received = fakeReviewBoard()
      const posted = await workspace.cli("review-board", "--server", `${SERVER}/`, "--review-request", "5", "--result", HISTORY)

      expect(posted).toStrictEqual({
        exitCode: 0,
        output: { ok: true, reviewRequest: 5, diffRevision: 1, comments: 1, url: `${SERVER}/r/5/` }
      })
      expect(new Set(received.map(({ authorization }) => authorization))).toStrictEqual(new Set(["token secret"]))
      expect(Object.fromEntries(new URLSearchParams(received.find(({ line }) => line.endsWith("/diff-comments/"))?.body))).toStrictEqual({
        filediff_id: "7",
        first_line: "1",
        num_lines: "1",
        text: "a & <b>\n\n観点: 命名",
        text_type: "plain",
        issue_opened: "true"
      })
    }))
})
