import { describe, expect, it } from "vitest"
import { localTimeLabel } from "./local-time.ts"

describe("localTimeLabel", () => {
  it("UTCの時刻を、年月日をスラッシュで区切り、0で桁をそろえて、ローカル時刻で秒まで書く", () => {
    expect(localTimeLabel(new Date("2026-12-31T15:04:05.000Z"))).toBe("2027/01/01 00:04:05")
  })
})
