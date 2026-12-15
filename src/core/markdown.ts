export const fencedBlock = (text: string, info: string): string => {
  const longest = Math.max(0, ...[...text.matchAll(/`+/gu)].map(([run]) => run.length))
  const fence = "`".repeat(Math.max(3, longest + 1))

  return `${fence}${info}\n${text}\n${fence}`
}

export const fencedText = (block: string, info: string): string | undefined => {
  const fence = /^`{3,}/u.exec(block)?.[0]

  if (fence === undefined) return undefined

  const text = block.slice(fence.length + info.length + 1, block.length - fence.length - 1)

  return fencedBlock(text, info) === block ? text : undefined
}
