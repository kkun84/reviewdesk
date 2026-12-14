import { currentVersion } from "./release/current-version.ts"

process.stdout.write(`${currentVersion(new URL("../", import.meta.url))}\n`)
