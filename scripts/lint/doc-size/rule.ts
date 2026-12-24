interface Doc {
  readonly path: string
  readonly bytes: number
}

export interface DocPolicy {
  readonly limits: ReadonlyMap<string, number>
  readonly unlimited: ReadonlyArray<RegExp>
}

const DOCUMENT = /\.(?:markdown|md|mdc|mdx)$/iu

export const isDocument = (path: string): boolean => DOCUMENT.test(path)

export const checkDocs = ({ limits, unlimited }: DocPolicy, docs: ReadonlyArray<Doc>): ReadonlyArray<string> => {
  const paths = new Set(docs.map(({ path }) => path))

  const violations = docs.flatMap(({ path, bytes }) => {
    const limit = limits.get(path)

    if (limit === undefined) {
      return unlimited.some((pattern) => pattern.test(path)) ? [] : [`${path}: new document without a size limit`]
    }

    return bytes > limit ? [`${path}: ${bytes} bytes, ${bytes - limit} over the limit of ${limit}`] : []
  })

  const missing = [...limits.keys()].flatMap((path) => (paths.has(path) ? [] : [`${path}: has a size limit but does not exist`]))

  return [...violations, ...missing]
}
