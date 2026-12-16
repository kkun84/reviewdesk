import type { H } from "../kit.ts"
import { CODICONS, SETI } from "./glyphs.ts"

export type CodiconName = keyof typeof CODICONS

export const Codicon = (h: H, name: CodiconName, extra?: string) =>
  h.span
    .class("codicon", `codicon-${name}`, extra)
    .attr("aria-hidden", "true")
    .children(
      h.svg
        .attrs({ viewBox: "0 0 16 16", width: "16", height: "16", fill: "currentColor" })
        .children(
          CODICONS[name].map((path) =>
            path.startsWith("E")
              ? h.path.attrs({ d: path.slice(1), "fill-rule": "evenodd", "clip-rule": "evenodd" })
              : h.path.attr("d", path)
          )
        )
    )

const SETI_BY_EXTENSION = new Map<string, keyof typeof SETI>(
  Object.entries({
    c: "c",
    h: "h",
    cpp: "cpp",
    cc: "cpp",
    cxx: "cpp",
    hpp: "cpp",
    ts: "typescript",
    mts: "typescript",
    cts: "typescript",
    tsx: "react",
    jsx: "react",
    js: "javascript",
    mjs: "javascript",
    cjs: "javascript",
    json: "json",
    jsonc: "json",
    md: "markdown",
    py: "python",
    go: "go",
    rs: "rust",
    java: "java",
    cs: "csharp",
    html: "html",
    htm: "html",
    css: "css",
    yml: "yaml",
    yaml: "yaml",
    sh: "shell",
    bash: "shell",
    rb: "ruby",
    php: "php",
    xml: "xml",
    sql: "sql"
  })
)

export const FileIcon = (h: H, path: string) => {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase()
  const glyph = SETI[SETI_BY_EXTENSION.get(name.slice(name.lastIndexOf(".") + 1)) ?? "default"]

  return h.span
    .class("file-icon-glyph")
    .style({ "--seti-dark": glyph.dark, "--seti-light": glyph.light })
    .attr("aria-hidden", "true")
    .children(h.svg.attrs({ viewBox: `0 -1000 ${glyph.width} 1000`, fill: "currentColor" }).children(h.path.attr("d", glyph.d)))
}
