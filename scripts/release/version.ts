const manifestVersion = /^(?<major>0|[1-9]\d*)\.(?<minor>0|[1-9]\d*)\.0$/u

export const prereleaseVersion = (version: string, commitCount: number): string => {
  const match = manifestVersion.exec(version)
  const major = match?.groups?.["major"]
  const minor = match?.groups?.["minor"]

  if (major === undefined || minor === undefined) {
    throw new Error(`package.jsonのversionは、パッチを0にした形(例: 0.1.0)で書きます: ${version}`)
  }

  if (Number(minor) % 2 === 0) {
    throw new Error(`プレリリースのマイナーは奇数にします(VS Codeの推奨。偶数は安定版): ${version}`)
  }

  if (!Number.isSafeInteger(commitCount) || commitCount < 1) {
    throw new Error(`mainのコミットの数を数えられませんでした: ${commitCount}`)
  }

  return `${major}.${minor}.${commitCount}`
}
