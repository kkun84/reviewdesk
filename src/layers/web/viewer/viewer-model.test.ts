import { describe, expect, it } from "vitest"
import { sampleSarif } from "../../test/runs.ts"
import { TEXTS } from "./texts.ts"
import { pageTitle } from "./viewer-commands.ts"
import { EMPTY, load } from "./viewer-model.ts"

describe("Viewerのページの題", () => {
  it("ページの題は、読み込むまでは道具の名前、読み込んだ後はレビューの対象にする", () => {
    expect(pageTitle(TEXTS.ja, EMPTY)).toBe("swarm-reviewの結果")
    expect(pageTitle(TEXTS.ja, load(sampleSarif))).toBe("src - swarm-review")
    expect(pageTitle(TEXTS.en, load("{}"))).toBe("swarm-review results")
  })
})
