import { describe, expect, it } from "vitest"
import { isAbsoluteUri, isHttpUri, publicUri } from "./uri.ts"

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

describe("publicUri", () => {
  it.each([
    ["https://user:token@example.com/app.git", "https://example.com/app.git"],
    ["HTTPS://token@example.com:8443/app.git", "HTTPS://example.com:8443/app.git"],
    ["http://a:p@ss@example.com", "http://example.com"],
    ["ssh://git:secret@example.com/app.git", "ssh://git@example.com/app.git"],
    ["SSH://git:secret@example.com/app.git", "SSH://git@example.com/app.git"],
    ["svn+ssh://me:p:w@example.com/app", "svn+ssh://me@example.com/app"],
    ["git+https://token@example.com/app", "git+https://example.com/app"],
    ["svn://me:secret@example.com/app", "svn://example.com/app"],
    ["sftp://me@example.com/app", "sftp://example.com/app"]
  ])("%sから、認証情報を除く", (uri, expected) => {
    expect(publicUri(uri)).toBe(expected)
  })

  it.each([
    ["file:///home/me/app", "file:///app"],
    ["file:///C:/Users/me/app/", "file:///app/"],
    ["FILE://host/share/app", "file:///app"],
    ["file:///app", "file:///app"],
    ["file:///C:\\Users\\me\\app", "file:///app"],
    ["file:C:\\Users\\me\\app", "file:///app"],
    ["C:/Users/me/app", "file:///app"],
    ["c:\\Users\\me\\app", "file:///app"]
  ])("%sから、手元のフォルダの場所を除いて名前だけを残す", (uri, expected) => {
    expect(publicUri(uri)).toBe(expected)
  })

  it.each([
    "https://example.com/@scope/app.git",
    "https://example.com/app?by=a@b",
    "https://example.com/app#a@b",
    "https://example.com/?from=https://a@b",
    "https://example.com/?from=ssh://a:b@c",
    "https://example.com/?from=file:///home/me/app",
    "ssh://git@example.com/app.git",
    "ssh://example.com:22/a@b",
    "svn://example/repo",
    "urn:example:repo"
  ])("%sは、そのまま残す", (uri) => {
    expect(publicUri(uri)).toBe(uri)
  })
})
