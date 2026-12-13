import { parseSarif } from "../../../core/parse-run.ts"

const cache = new Map<string, ReturnType<typeof parseSarif>>()

export const parseOnce = (text: string): ReturnType<typeof parseSarif> => {
  const cached = cache.get(text)

  if (cached !== undefined) return cached

  const parsed = parseSarif(text)
  cache.clear()
  cache.set(text, parsed)

  return parsed
}
