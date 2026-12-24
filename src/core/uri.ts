const ABSOLUTE_URI = /^[A-Za-z][A-Za-z0-9+.-]*:[!-~\u{A1}-\u{10FFFF}]+$/u

const HTTP_URI = /^[Hh][Tt][Tt][Pp][Ss]?:\/\/(?![/?#])[!-~\u{A1}-\u{10FFFF}]+$/u

const USER_OUTSIDE_SSH = /^((?!(?:[a-z0-9+.-]*\+)?ssh:)[a-z][a-z0-9+.-]*:\/\/)[^/?#]*@/iu

const PASSWORD = /^([a-z][a-z0-9+.-]*:\/\/[^/?#:@]*):[^/?#]*@/iu

const LOCAL_FOLDERS = /^(?:file:|(?=[a-z]:[\\/]))(?:[^\\/]*[\\/])+(?=[^\\/])/iu

export const publicUri = (uri: string): string =>
  uri.replace(USER_OUTSIDE_SSH, "$1").replace(PASSWORD, "$1@").replace(LOCAL_FOLDERS, "file:///")

export const isAbsoluteUri = (text: string): boolean => ABSOLUTE_URI.test(text)

export const isHttpUri = (text: string): boolean => HTTP_URI.test(text)
