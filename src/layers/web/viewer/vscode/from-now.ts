const UNITS: ReadonlyArray<readonly [seconds: number, unit: Unit]> = [
  [31_536_000, "year"],
  [2_592_000, "month"],
  [604_800, "week"],
  [86_400, "day"],
  [3600, "hour"],
  [60, "minute"],
  [1, "second"]
]

type Unit = "year" | "month" | "week" | "day" | "hour" | "minute" | "second"

const JA: Readonly<Record<Unit, string>> = {
  year: "年前",
  month: "か月前",
  week: "週間前",
  day: "日前",
  hour: "時間前",
  minute: "分前",
  second: "秒前"
}

const NOW_SECONDS = 30

const MILLISECONDS = 1000

export const fromNow = (time: string, now: string, language: "ja" | "en"): string => {
  const seconds = Math.floor((new Date(now).getTime() - new Date(time).getTime()) / MILLISECONDS)

  if (!Number.isFinite(seconds)) return language === "ja" ? "不明" : "unknown"

  if (seconds < NOW_SECONDS) return language === "ja" ? "現在" : "now"

  const [size, unit] = UNITS.find(([unitSeconds]) => seconds >= unitSeconds) ?? [1, "second"]
  const count = Math.floor(seconds / size)

  return language === "ja" ? `${count} ${JA[unit]}` : `${count} ${unit}${count === 1 ? "" : "s"} ago`
}
