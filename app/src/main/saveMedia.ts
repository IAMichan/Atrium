import { open, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { dialog, net, type BrowserWindow } from 'electron'
import type { CoreConnection } from '../shared/ipc'
import { markFromInternet } from './util/fromInternet'
import { numberedName, sanitizeFileName } from './util/names'
import { bareCoreMediaUrl, isCoreMediaUrl } from './util/urls'

const MAX_FILES = 500
const MAX_BYTES = 2 * 1024 ** 3

interface Input {
  url: string
  name: string
}

/** `fits` says which addresses of the core are allowed; without it only the media of chats. */
export function checkFiles(
  files: unknown,
  core: CoreConnection | null,
  fits: (url: unknown, baseUrl: string) => boolean = isCoreMediaUrl,
): Input[] {
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) {
    throw new Error('Choose at least one file to save.')
  }
  if (!core) throw new Error('Atrium is still starting. Try again in a moment.')
  for (const file of files as Partial<Input>[]) {
    if (!file || typeof file.name !== 'string' || !fits(file.url, core.baseUrl)) {
      throw new Error('Atrium can only save its own media.')
    }
  }
  return files as Input[]
}

/** Creates the file under a name nobody uses yet: "wx" fails instead of overwriting. */
async function createUnique(
  dir: string,
  name: string,
): Promise<{ path: string; handle: Awaited<ReturnType<typeof open>> }> {
  for (let n = 0; n < 1000; n += 1) {
    const path = join(dir, numberedName(name, n))
    try {
      return { path, handle: await open(path, 'wx') }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw new Error('There are too many files with this name in that folder.')
}

class TooLarge extends Error {}

/** Streams the file to disk piece by piece, so a long video never sits in memory. */
async function download(
  url: string,
  token: string,
  handle: Awaited<ReturnType<typeof open>>,
): Promise<void> {
  const response = await net.fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: 'manual',
    signal: AbortSignal.timeout(10 * 60_000),
  })
  if (response.status !== 200 || !response.body) throw new Error('Atrium could not read this file.')
  let size = 0
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    size += value.byteLength
    if (size > MAX_BYTES) {
      await reader.cancel()
      throw new TooLarge()
    }
    await handle.write(value)
  }
}

/** Asks for a folder and saves the files there. Returns how many were saved; null if cancelled. */
export async function saveMedia(
  files: unknown,
  core: CoreConnection | null,
  parent: BrowserWindow | null,
): Promise<number | null> {
  const list = checkFiles(files, core)
  const options = {
    properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>,
  }
  const chosen = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options)
  const dir = chosen.filePaths[0]
  if (chosen.canceled || !dir || !core) return null
  const saved = await saveInto(dir, list, core)
  await Promise.all(saved.map((path) => markFromInternet(path)))
  return saved.length
}

/** Saves the files in a folder and gives their paths. Throws only when none could be saved. */
export async function saveInto(
  dir: string,
  list: Input[],
  core: CoreConnection,
): Promise<string[]> {
  const saved: string[] = []
  let lastError = ''
  for (const file of list) {
    let created: Awaited<ReturnType<typeof createUnique>> | null = null
    try {
      created = await createUnique(dir, sanitizeFileName(file.name))
      const { handle } = created
      await download(bareCoreMediaUrl(file.url), core.token, handle)
      await created.handle.close()
      saved.push(created.path)
    } catch (error) {
      lastError =
        error instanceof TooLarge
          ? 'A file is too large to save.'
          : error instanceof Error
            ? error.message
            : 'Could not save.'
      if (created) {
        await created.handle.close().catch(() => undefined)
        await rm(created.path, { force: true })
      }
    }
  }
  if (saved.length === 0 && lastError) throw new Error(`Could not save the files. ${lastError}`)
  return saved
}
