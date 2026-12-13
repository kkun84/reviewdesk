const LINE_BREAK = /\r\n|\r|\n/gu

const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/gu

export const inlineText = (text: string): string => text.replaceAll(LINE_BREAK, " ").replaceAll(ASCII_PUNCTUATION, "\\$&")

export const fencedBlock = (text: string, info: string): string => {
  const longest = Math.max(0, ...[...text.matchAll(/`+/gu)].map(([run]) => run.length))
  const fence = "`".repeat(Math.max(3, longest + 1))

  return `${fence}${info}\n${text}\n${fence}`
}

const tableRow = (cells: ReadonlyArray<string>): string => `| ${cells.join(" | ")} |`

export const table = (header: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): string =>
  [tableRow(header), tableRow(header.map(() => "---")), ...rows.map((row) => tableRow(row))].join("\n")

const linkSegment = (segment: string): string => encodeURIComponent(segment).replaceAll("(", "%28").replaceAll(")", "%29")

export const relativeLink = (segments: ReadonlyArray<string>, fragment?: string): string =>
  `${segments.map((segment) => linkSegment(segment)).join("/")}${fragment === undefined ? "" : `#${fragment}`}`
