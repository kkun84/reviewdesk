const pad = (value: number): string => String(value).padStart(2, "0")

interface LocalFields {
  readonly date: string
  readonly hours: string
  readonly minutes: string
  readonly seconds: string
}

export const localFields = (time: Date): LocalFields => ({
  date: `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`,
  hours: pad(time.getHours()),
  minutes: pad(time.getMinutes()),
  seconds: pad(time.getSeconds())
})

export const localTimeLabel = (time: Date): string => {
  const { date, hours, minutes } = localFields(time)

  return `${date} ${hours}:${minutes}`
}
