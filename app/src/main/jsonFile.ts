import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Reads a JSON file. A missing or broken file is not an error: the caller gets undefined. */
export async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as unknown
  } catch {
    return undefined
  }
}

const writes = new Map<string, Promise<void>>()

/** Writes to a temporary file and renames it, so a crash never leaves half a file. */
export function writeJson(
  file: string,
  value: unknown,
  { flush = false } = {}, // waits until the disk has it
): Promise<void> {
  const run = async (): Promise<void> => {
    await mkdir(dirname(file), { recursive: true })
    const temp = `${file}.${process.pid}.tmp`
    await writeFile(temp, JSON.stringify(value, null, 2), { mode: 0o600, flush })
    for (let attempt = 0; ; attempt += 1) {
      try {
        await rename(temp, file)
        return
      } catch (error) {
        // Windows: a virus scanner can hold the target for a moment.
        if (attempt >= 5) {
          await rm(temp, { force: true })
          throw error
        }
        await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)))
      }
    }
  }
  const next = (writes.get(file) ?? Promise.resolve()).catch(() => undefined).then(run)
  writes.set(file, next)
  return next
}

/** For the moment a window closes, when an async write might not finish. */
export function writeJsonSync(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600 })
  renameSync(temp, file)
}
