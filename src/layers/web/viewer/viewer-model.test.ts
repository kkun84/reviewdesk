import { describe, expect, it } from "vitest"
import { sampleSarif } from "../../test/runs.ts"
import { TEXTS } from "./texts.ts"
import { EMPTY, load, pageTitle } from "./viewer-model.ts"

describe("Viewerのページの題", () => {
  it("ページの題は、読み込むまではツールの名前、読み込んだ後はレビューの対象にする", () => {
    expect(pageTitle(TEXTS.ja, EMPTY)).toBe("Reviewdeskビューア")
    expect(pageTitle(TEXTS.ja, load(sampleSarif))).toBe("src - Reviewdesk")
    expect(pageTitle(TEXTS.en, load("{}"))).toBe("Reviewdesk Viewer")
  })
})
