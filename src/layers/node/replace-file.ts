import { randomBytes } from "node:crypto"
import { mkdir, rename, rm, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { Schema } from "effect"

const isHeld = Schema.is(Schema.Struct({ code: Schema.Literals(["EPERM", "EACCES", "EBUSY"]) }))

const TEMP_SUFFIX_BYTES = 6

const RENAME_ATTEMPTS = 20
const RENAME_RETRY_MS = 10

const renameOver = async (from: string, to: string, attempt = 1): Promise<void> => {
  try {
    await rename(from, to)
  } catch (error) {
    if (attempt >= RENAME_ATTEMPTS || !isHeld(error)) {
      throw error
    }

    await delay(RENAME_RETRY_MS * attempt)
    await renameOver(from, to, attempt + 1)
  }
}

type WriteData = (path: string, data: Uint8Array) => Promise<void>

export const replaceFile = async (absolute: string, data: Uint8Array, write: WriteData = writeFile): Promise<void> => {
  const temporary = `${absolute}.${randomBytes(TEMP_SUFFIX_BYTES).toString("hex")}.tmp`
  await mkdir(dirname(absolute), { recursive: true })

  try {
    await write(temporary, data)
    await renameOver(temporary, absolute)
  } catch (error) {
    await rm(temporary, { force: true })

    throw error
  }
}
