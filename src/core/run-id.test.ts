import { describe, expect, it } from "vitest"
import { runId, runIdTime } from "./run-id.ts"

describe("runId", () => {
  it("現地の開始時刻を秒までと、4桁の乱数を並べる", () => {
    expect(runId(new Date("2026-12-01T08:03:09.500Z"), 0x3fa)).toBe("2026-12-01_17-03-09_03fa")
  })

  it("実行IDから開始時刻を秒まで戻す", () => {
    const time = new Date("2026-01-02T03:04:05.000Z")
    expect(runIdTime(runId(time, 65535))?.toISOString()).toBe(time.toISOString())
    expect(runIdTime("not-a-run")).toBeUndefined()
    expect(runIdTime("2026-13-99_00-00-00_0000")).toBeUndefined()
    expect(runIdTime("2026-02-30_00-00-00_0000")).toBeUndefined()
  })

  it("前後に文字の付いた名前は実行IDとして読まない", () => {
    expect(runIdTime("2026-12-11_17-13-00_0001")).toBeDefined()
    expect(runIdTime("x2026-12-11_17-13-00_0001")).toBeUndefined()
    expect(runIdTime("2026-12-11_17-13-00_0001-copy")).toBeUndefined()
  })

  it("同じタイムゾーンの中では、名前の順が時刻の順になる", () => {
    const earlier = runId(new Date("2026-09-30T23:59:59.000Z"), 65535)
    const later = runId(new Date("2026-10-01T00:00:00.000Z"), 0)
    expect(earlier < later).toBe(true)
  })
})
