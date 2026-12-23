export const isSafeRelativePath = (path: string): boolean =>
  !path.includes("\\") &&
  !/^[A-Za-z][A-Za-z0-9+.-]*:/u.test(path) &&
  path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..")

const PATH_ROOT = /^(?:\/\/(?=[^/]+\/[^/]+\/)|\/|[A-Za-z]:\/)/u

const SHARED_FOLDER = /^\/\/[^/]+\/[^/]/u

export const isAbsolutePath = (path: string): boolean => PATH_ROOT.test(path) && isSafeRelativePath(path.replace(PATH_ROOT, ""))

export const normalizePath = (path: string): string => {
  const unified = path.replaceAll("\\", "/")

  const body = unified
    .split("/")
    .filter((segment) => segment !== "" && segment !== ".")
    .join("/")

  if (SHARED_FOLDER.test(unified)) return `//${body}`

  return unified.startsWith("/") ? `/${body}` : body
}

export const isWorkspacePath = (path: string): boolean => path === "" || isSafeRelativePath(path)

export const joinPath = (...parts: ReadonlyArray<string>): string => {
  const named = parts.filter((part) => part !== "")
  const joined = named.join("/").replaceAll(/\/{2,}/gu, "/")

  return named[0] !== undefined && SHARED_FOLDER.test(named[0]) ? `/${joined}` : joined
}

export const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

export const isWithin = (path: string, folder: string): boolean => folder === "" || path === folder || path.startsWith(`${folder}/`)

export const isDirectChild = (path: string, parent: string): boolean =>
  path.startsWith(`${parent}/`) && isSafeRelativePath(path) && !path.slice(parent.length + 1).includes("/")

const CURRENT_FOLDER = "./"

export const pathToUri = (path: string): string =>
  path === ""
    ? CURRENT_FOLDER
    : path
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/")

export const folderUri = (path: string): string => (path === "" ? CURRENT_FOLDER : `${pathToUri(path)}/`)
