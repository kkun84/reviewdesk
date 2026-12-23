export const longestCommonCount = (before: ReadonlyArray<string>, after: ReadonlyArray<string>): number => {
  let previous = Array.from({ length: after.length + 1 }, () => 0)

  for (const line of before) {
    const counts = [0]

    for (const [at, other] of after.entries()) {
      counts.push(line === other ? (previous[at] ?? 0) + 1 : Math.max(previous[at + 1] ?? 0, counts[at] ?? 0))
    }

    previous = counts
  }

  return previous.at(-1) ?? 0
}
