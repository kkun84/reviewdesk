const pad = (value: number): string => String(value).padStart(2, "0")

interface LocalFields {
  readonly year: string
  readonly month: string
  readonly day: string
  readonly hours: string
  readonly minutes: string
  readonly seconds: string
}

export const localFields = (time: Date): LocalFields => ({
  year: String(time.getFullYear()),
  month: pad(time.getMonth() + 1),
  day: pad(time.getDate()),
  hours: pad(time.getHours()),
  minutes: pad(time.getMinutes()),
  seconds: pad(time.getSeconds())
})

export const localTimeLabel = (time: Date): string => {
  const { year, month, day, hours, minutes } = localFields(time)

  return `${year}-${month}-${day} ${hours}:${minutes}`
}

export const localTimeLabelToSecond = (time: Date): string => {
  const { year, month, day, hours, minutes, seconds } = localFields(time)

  return `${year}/${month}/${day} ${hours}:${minutes}:${seconds}`
}
