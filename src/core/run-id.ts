import { localFields } from "./local-time.ts"

export const runId = (time: Date, random: number): string => {
  const { year, month, day, hours, minutes, seconds } = localFields(time)

  return `${year}${month}${day}-${hours}${minutes}${seconds}-${random.toString(16).padStart(4, "0")}`
}

const RUN_ID_TIME = /(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-/u

export const runIdTime = (id: string): Date | undefined => {
  const match = RUN_ID_TIME.exec(id)

  if (match === null) return undefined

  const [year = 0, month = 0, day = 0, hours = 0, minutes = 0, seconds = 0] = match.slice(1).map(Number)
  const time = new Date(year, month - 1, day, hours, minutes, seconds)

  return runId(time, Number.parseInt(id.slice(-4), 16)) === id ? time : undefined
}
