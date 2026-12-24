const ABSOLUTE_URI = /^[A-Za-z][A-Za-z0-9+.-]*:[!-~\u{A1}-\u{10FFFF}]+$/u

const HTTP_URI = /^[Hh][Tt][Tt][Pp][Ss]?:\/\/(?![/?#])[!-~\u{A1}-\u{10FFFF}]+$/u

const USER_OUTSIDE_SSH = /^((?!(?:[A-Za-z0-9+.-]*\+)?[Ss][Ss][Hh]:)[A-Za-z][A-Za-z0-9+.-]*:\/\/)[^/?#]*@/u

const PASSWORD = /^([A-Za-z][A-Za-z0-9+.-]*:\/\/[^/?#:]*):[^/?#]*@/u

const PARENT_FOLDERS = /^(?:[Ff][Ii][Ll][Ee]:|(?=[A-Za-z]:[\\/]))(?:[^\\/]*[\\/])+(?=[^\\/])/u

export const shareableUri = (uri: string): string =>
  uri.replace(USER_OUTSIDE_SSH, "$1").replace(PASSWORD, "$1@").replace(PARENT_FOLDERS, "file:///")

export const isAbsoluteUri = (text: string): boolean => ABSOLUTE_URI.test(text)

export const isHttpUri = (text: string): boolean => HTTP_URI.test(text)
