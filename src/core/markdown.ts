export const fencedBlock = (text: string, info: string): string => {
  const longest = Math.max(0, ...[...text.matchAll(/`+/gu)].map(([run]) => run.length))
  const fence = "`".repeat(Math.max(3, longest + 1))

  return `${fence}${info}\n${text}\n${fence}`
}
