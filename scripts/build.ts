import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { bundle, bundleCode, nodeScript, portScripts, repositoryPath, writeScripts } from "./skill-scripts.ts"

const SCRIPT_FOLDERS = ["skills/reviewdesk-record/scripts", "skills/reviewdesk-respond/scripts"].map((folder) => repositoryPath(folder))

const VIEWER_SCRIPT = '<script type="module" src="./viewer.ts"></script>'

const buildExtension = async (): Promise<void> => {
  const code = await bundleCode({ input: "src/entrypoints/extension/extension.ts", minify: true, platform: "node" })
  await writeFile(repositoryPath("dist/extension.js"), code)
}

const EXTERNAL_FILE = /<(?!a\b)[a-z]+\b[^>]*?\s(?:src|srcset|href)=(?!["']?data:)[^>]*>|url\((?!["']?data:)[^)]*\)|@import\b[^;]*;/gu

const outsideFiles = (html: string, imports: ReadonlyArray<string>): ReadonlyArray<string> =>
  [...(html.match(EXTERNAL_FILE) ?? []), ...imports].map(
    (file) =>
      `外のファイルを読んでいます: ${file}。1つのHTMLファイルだけで配って動かすので、中身をHTMLかバンドルに含めるか、data:のURLにします`
  )

const maxPixels = (property: string): number => (/^(?:border|outline|box-shadow)/u.test(property) ? 6 : 2)

const pixelLengths = (html: string): ReadonlyArray<string> =>
  [...html.matchAll(/([\w-]+):[^:;{}]*\dpx[^:;{}]*/gu)].flatMap(([declaration, property = ""]) =>
    [...declaration.matchAll(/[\d.]+(?=px)/gu)].some(([length]) => Number(length) > maxPixels(property))
      ? [
          `pxの長さがあります: ${declaration}。ブラウザの文字の大きさの設定に従うように、remで書きます(16px = 1rem)。pxは、6px以下の線と角丸と、線の幅の分の2px以下の調整だけに使います`
        ]
      : []
  )

const replyBoxLayout = (html: string): ReadonlyArray<string> => {
  const declarations = /\.discussion textarea \{([^}]*)\}/u.exec(html)?.[1] ?? ""

  return /\scontain: size layout;/u.test(declarations) && /\sheight: /u.test(declarations)
    ? []
    : [
        ".discussion textareaに、contain: size layoutとheightの両方を書きます。containが無いと、返信を1文字入力するたびに、指摘を含む表全体のレイアウトを計算し直し、大きなファイルで入力が遅れます。sizeを付けるとrowsから高さが決まらないので、heightも要ります"
      ]
}

const TEXT_COLORS = ["fg", "muted", "accent", "error", "warning", "note", "done"]

const TEXTS_ON = {
  bg: TEXT_COLORS,
  panel: TEXT_COLORS,
  notice: ["fg", "error"],
  added: ["fg", "muted"],
  removed: ["fg", "muted"],
  mark: ["fg"],
  line: ["fg"],
  "accent-bg": ["on-accent"]
}

const TEXT_PAIRS = Object.entries(TEXTS_ON).flatMap(([background, texts]) => texts.map((text) => ({ text, background })))

const luminance = (color: string): number => {
  const digits = color.length === 4 ? color.replaceAll(/[\da-f]/gu, "$&$&") : color

  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => {
    const value = Number.parseInt(digits.slice(at, at + 2), 16) / 255

    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

const contrast = (one: string, other: string): number => {
  const [darker = 0, lighter = 0] = [luminance(one), luminance(other)].toSorted((a, b) => a - b)

  return (lighter + 0.05) / (darker + 0.05)
}

const lowContrasts = (html: string): ReadonlyArray<string> => {
  const [light = [], dark = []] = [...html.matchAll(/:root \{([^}]*)\}/gu)].map(([, block = ""]) =>
    [...block.matchAll(/--([\w-]+): (#[\da-f]+);/gu)].map(([, name = "", color = ""]) => [name, color] as const)
  )

  return [
    { scheme: "明るい", colors: new Map(light) },
    { scheme: "暗い", colors: new Map([...light, ...dark]) }
  ].flatMap(({ scheme, colors }) =>
    TEXT_PAIRS.flatMap(({ text, background }) => {
      const ratio = contrast(colors.get(text) ?? "", colors.get(background) ?? "")

      return ratio >= 4.5
        ? []
        : [`${scheme}配色で、--${background}の上の--${text}の文字のコントラスト比が${ratio.toFixed(2)}です。4.5以上になる色に変えます`]
    })
  )
}

const uncheckedColors = (html: string): ReadonlyArray<string> => {
  const checked = { background: TEXT_PAIRS.map(({ background }) => background), color: TEXT_PAIRS.map(({ text }) => text) }

  return [...html.matchAll(/[\s;](background|color|--level)(?:-color)?: ([^;]*);/gu)].flatMap(([declaration, property, value = ""]) => {
    const known = new Set(["inherit", "none", "level", ...checked[property === "background" ? "background" : "color"]])

    return (value.match(/(?<=--)[\w-]+/gu) ?? [value]).every((color) => known.has(color))
      ? []
      : [
          `コントラスト比を確かめていない色があります: ${declaration.trim()}。色は:rootに明暗の両方の値を持つ変数で書き、重ねて使う文字と背景の組をscripts/build.tsのTEXTS_ONに足します`
        ]
  })
}

const buildViewer = async (): Promise<void> => {
  const template = await readFile(repositoryPath("src/entrypoints/web/viewer.html"), "utf8")
  const { code, imports } = await bundle({ input: "src/entrypoints/web/viewer.ts", minify: true, platform: "browser" })

  if (!template.includes(VIEWER_SCRIPT)) throw new Error(`src/entrypoints/web/viewer.htmlに${VIEWER_SCRIPT}がありません`)

  const problems = [
    ...outsideFiles(template.replace(VIEWER_SCRIPT, ""), imports),
    ...pixelLengths(template),
    ...replyBoxLayout(template),
    ...lowContrasts(template),
    ...uncheckedColors(template)
  ]

  if (problems.length > 0) throw new Error(["src/entrypoints/web/viewer.htmlを直してください", ...problems].join("\n"))

  await writeFile(
    repositoryPath("dist/reviewdesk-viewer.html"),
    template.replace(VIEWER_SCRIPT, () => `<script type="module">${code.replaceAll("</script", "<\\/script")}</script>`)
  )
}

const buildSkillScripts = async (): Promise<void> => {
  const scripts = [await nodeScript(), ...(await portScripts())]
  await Promise.all(SCRIPT_FOLDERS.map((folder) => writeScripts(folder, scripts)))
}

await Promise.all([repositoryPath("dist"), ...SCRIPT_FOLDERS].map((folder) => rm(folder, { recursive: true, force: true })))

await mkdir(repositoryPath("dist"), { recursive: true })

await Promise.all([buildExtension(), buildViewer(), buildSkillScripts()])
