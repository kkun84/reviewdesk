export const criterionId = (relativePath: string): string => relativePath.replace(/\.md$/iu, "")

export const findingsFileName = (id: string): string => `${id.replaceAll("/", "__")}.jsonl`

export const isCriteriaFile = (path: string): boolean => /\.md$/iu.test(path)

export const conflictingCriteria = (ids: ReadonlyArray<string>): ReadonlyArray<string> => {
  const keys = ids.map((id) => findingsFileName(id).toLowerCase())

  return ids.filter((_, at) => keys.filter((key) => key === keys[at]).length > 1)
}
