const ABSOLUTE_URI = /^[A-Za-z][A-Za-z0-9+.-]*:[!-~\u{A1}-\u{10FFFF}]+$/u

const HTTP_URI = /^[Hh][Tt][Tt][Pp][Ss]?:\/\/(?![/?#])[!-~\u{A1}-\u{10FFFF}]+$/u

export const isAbsoluteUri = (text: string): boolean => ABSOLUTE_URI.test(text)

export const isHttpUri = (text: string): boolean => HTTP_URI.test(text)
