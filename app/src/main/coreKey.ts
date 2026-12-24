import { randomBytes } from 'node:crypto'
import { readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import { writeJson } from './jsonFile'
import { canEncrypt, decryptText, encryptText } from './secrets'
import { FileKey } from './util/fileKey'

/** A keyring that asks for its password must not keep the chats waiting. */
const WAIT_MS = 10_000

/**
 * The key that the core seals the sign-ins with, on Windows and Linux. On macOS the keychain would
 * ask for permission again after every update, because the app is not signed with a certificate of
 * Apple.
 */
export function coreKey(onLate: () => void): () => Promise<string | null> {
  const windows = process.platform === 'win32'
  if (!windows && process.platform !== 'linux') return () => Promise.resolve(null)
  const file = join(app.getPath('userData'), 'core-key.json')
  const key = new FileKey({
    read: async () => {
      let text: string
      try {
        text = await readFile(file, 'utf8')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
      }
      const { sealed } = JSON.parse(text) as { sealed?: unknown }
      if (typeof sealed !== 'string') throw new Error('core-key.json is damaged')
      return sealed
    },
    // On the disk for sure: what is sealed with it is lost without it.
    write: (sealed) => writeJson(file, { sealed }, { flush: true }),
    canEncrypt,
    encrypt: encryptText,
    decrypt: decryptText,
    random: () => randomBytes(32).toString('base64'),
    onLate,
    waitMs: WAIT_MS,
    ...(windows && {
      nextStart: true,
      setAside: () => rename(file, `${file}.old-${Date.now()}`),
    }),
  })
  return () => key.get()
}
