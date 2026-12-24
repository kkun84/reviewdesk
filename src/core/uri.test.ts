import { describe, expect, it } from "vitest"
import { isAbsoluteUri, isHttpUri } from "./uri.ts"

describe("isHttpUri", () => {
  it.each(["http://example.com", "HTTPS://example.com/a?b=c#d", "https://localhost:8080/rules"])("%sは開ける", (text) => {
    expect(isHttpUri(text)).toBe(true)
  })

  it.each(["", "/rules", "example.com", "https://", "https:///rules", "https://a b", "javascript:alert(1)", "file:///a", " https://a"])(
    "%jは拒む",
    (text) => {
      expect(isHttpUri(text)).toBe(false)
    }
  )
})

describe("isAbsoluteUri", () => {
  it.each(["https://github.com/example/app.git", "svn://example/repo", "svn+ssh://host/repo", "file:///C:/repo", "urn:example:repo"])(
    "%sは絶対URI",
    (text) => {
      expect(isAbsoluteUri(text)).toBe(true)
    }
  )

  it.each(["", "repo", "/srv/repo", "git@github.com:example/app.git", "https:", "svn://a b", "1a:b"])("%jは絶対URIではない", (text) => {
    expect(isAbsoluteUri(text)).toBe(false)
  })
})
