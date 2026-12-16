import { describe, expect, it } from "vitest"
import { fromNow } from "./from-now.ts"
import { languageOf, tokenizeLines, type Token } from "./syntax.ts"

const kinds = (tokens: ReadonlyArray<Token> | undefined): ReadonlyArray<string> =>
  (tokens ?? []).flatMap((token) => (token.text.trim() === "" ? [] : [`${token.kind}:${token.text.trim()}`]))

describe("tokenizeLines", () => {
  it("Cは、ディレクティブ、型、関数、変数、制御、コメントを、VS Codeの色分けと同じ種類に分ける", () => {
    const [include, signature, body, comment] = tokenizeLines(
      [
        "#include <stdint.h>",
        "int16_t filter_average(const int16_t *values, uint8_t n)",
        "    return sum / n; /* 平均",
        "   を返す */ int x;"
      ],
      languageOf("src/filter.c")
    )

    expect(kinds(include)).toStrictEqual(["directive:#include", "string:<stdint.h>"])
    expect(kinds(signature)).toContain("function:filter_average")
    expect(kinds(signature)).toContain("type:int16_t")
    expect(kinds(signature)).toContain("keyword:const")
    expect(kinds(signature)).toContain("variable:values")
    expect(kinds(body)).toStrictEqual(["control:return", "variable:sum", "punctuation:/", "variable:n", "punctuation:;", "comment:/* 平均"])
    expect(kinds(comment)).toStrictEqual(["comment:を返す */", "keyword:int", "variable:x", "punctuation:;"])
  })

  it("Markdownは、フロントマターのキー、見出し、箇条書きの印、コードを分け、JSONはキーと値を分ける", () => {
    const md = tokenizeLines(["---", 'shortDescription: "整数"', "---", "# 見出し", "- `code` を書く"], languageOf("criteria/a.md"))

    expect(kinds(md[1])).toStrictEqual(["keyword:shortDescription", "punctuation::", 'string:"整数"'])
    expect(kinds(md[3])).toStrictEqual(["heading:# 見出し"])
    expect(kinds(md[4])).toStrictEqual(["tag:-", "string:`code`", "text:を書く"])
    expect(kinds(tokenizeLines(['{"a": 1, "b": true}'], languageOf("x.json"))[0])).toStrictEqual([
      "punctuation:{",
      'key:"a":',
      "number:1",
      "punctuation:,",
      'key:"b":',
      "constant:true",
      "punctuation:}"
    ])
  })

  it("Pythonは#からをコメントにし、知らない拡張子はそのままの文にする", () => {
    expect(kinds(tokenizeLines(["def f(x):  # 説明"], languageOf("a.py"))[0])).toStrictEqual([
      "keyword:def",
      "function:f",
      "punctuation:(",
      "text:x",
      "punctuation:):",
      "comment:# 説明"
    ])
    expect(languageOf("README").id).toBe("plaintext")
    expect(tokenizeLines(["a b", ""], languageOf("x.txt"))).toStrictEqual([[{ text: "a b", kind: "text" }], []])
  })
})

describe("fromNow", () => {
  it("VS Codeと同じく、30秒未満は「現在」、それ以上は最も大きい単位で、何前かを出す", () => {
    const now = "2026-12-16T10:00:00.000Z"

    expect(fromNow("2026-12-16T09:59:40.000Z", now, "ja")).toBe("現在")
    expect(fromNow("2026-12-16T09:59:28.000Z", now, "ja")).toBe("32 秒前")
    expect(fromNow("2026-12-12T10:00:00.000Z", now, "ja")).toBe("4 日前")
    expect(fromNow("2026-12-12T10:00:00.000Z", now, "en")).toBe("4 days ago")
    expect(fromNow("2026-12-16T08:59:00.000Z", now, "en")).toBe("1 hour ago")
    expect(fromNow("bad", now, "en")).toBe("unknown")
  })
})
