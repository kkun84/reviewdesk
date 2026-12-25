import { describe, expect, it } from "vitest"
import { isAbsoluteUri, isHttpUri, shareableUri } from "./uri.ts"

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

describe("shareableUri", () => {
  it.each([
    ["https://user:dummy@example.com/app.git", "https://example.com/app.git"],
    ["HTTPS://dummy@example.com:8443/app.git", "HTTPS://example.com:8443/app.git"],
    ["http://a:p@ss@example.com", "http://example.com"],
    ["svn://me:dummy@example.com/app", "svn://example.com/app"],
    ["git+https://dummy@example.com/app", "git+https://example.com/app"]
  ])("%sから、ユーザー名、パスワード、トークンを除く", (uri, expected) => {
    expect(shareableUri(uri)).toBe(expected)
  })

  it.each([
    ["ssh://git:dummy@example.com:22/app.git", "ssh://git@example.com:22/app.git"],
    ["SSH://me@example.org:d:u@example.com/app.git", "SSH://me@example.org@example.com/app.git"],
    ["svn+ssh://me:dummy@example.com/app", "svn+ssh://me@example.com/app"]
  ])("SSHの%sからはパスワードだけを除き、接続に要るユーザー名を残す", (uri, expected) => {
    expect(shareableUri(uri)).toBe(expected)
  })

  it.each([
    ["file:///home/me/app", "file:///app"],
    ["file:///C:/Users/me/app/", "file:///app/"],
    ["FILE://host/share/app", "file:///app"],
    ["file:///C:\\Users\\me\\app", "file:///app"],
    ["C:/Users/me/app", "file:///app"],
    ["c:\\Users\\me\\app", "file:///app"]
  ])("%sから、手元のフォルダの場所を除き、リポジトリのフォルダの名前を残す", (uri, expected) => {
    expect(shareableUri(uri)).toBe(expected)
  })

  it.each([
    "https://example.com/@scope/app.git",
    "https://example.com/app?by=a:b@c",
    "https://example.com/app#a:b@c",
    "https://example.com?by=a:b@c",
    "https://example.com#a:b@c",
    "ssh://git@example.com:22/a@b",
    "ssh://example.com?by=a:b@c",
    "ssh://example.com#a:b@c",
    "https://example.com/?from=file:///home/me/app",
    "https://example.com/?from=ssh://a:b@c",
    "file:///app",
    "file:///",
    "urn:example:repo"
  ])("%sは変えない", (uri) => {
    expect(shareableUri(uri)).toBe(uri)
  })
})
