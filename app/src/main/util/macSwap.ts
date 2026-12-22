/**
 * Replaces the Mac app bundle. Squirrel.Mac, and so electron-updater, refuses builds without an
 * Apple developer signature, so this downloads the release zip, checks it and swaps the folders.
 */
import { mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { isNewer } from './semver'
import { fileHash } from './updateFiles'

const PREFIX = '.atrium-update-'
export const BUNDLE_ID = 'chat.atrium.app'

export interface SwapTools {
  /** Runs a system tool and returns its output; throws when it fails. */
  run(command: string, args: string[]): Promise<string>
  rename?: typeof rename
}

export interface Staged {
  /** Temporary folder next to the app, so a rename stays on one disk. */
  folder: string
  app: string
  version: string
}

async function inspect(app: string, version: string, tools: SwapTools): Promise<void> {
  // Ad-hoc signed: this proves the bundle is complete and unchanged, not who made it.
  await tools.run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
  const plist = join(app, 'Contents', 'Info.plist')
  const read = async (key: string): Promise<string> =>
    (await tools.run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist])).trim()
  if ((await read('CFBundleIdentifier')) !== BUNDLE_ID) {
    throw new Error('The download is not Atrium.')
  }
  if ((await read('CFBundleShortVersionString')) !== version) {
    throw new Error('The download has an unexpected version.')
  }
}

export interface PrepareOptions {
  bundle: string
  version: string
  current: string
  sha256: string
  /** Saves the release zip to this file. */
  download(file: string): Promise<void>
}

/** Downloads, checks the hash, unpacks beside the app and checks the result. Changes nothing yet. */
export async function prepareBundle(options: PrepareOptions, tools: SwapTools): Promise<Staged> {
  const { bundle, version, current } = options
  if (!isNewer(version, current)) throw new Error('That version is not newer.')
  await cleanStaging(bundle)
  const folder = await mkdtemp(join(dirname(bundle), PREFIX))
  try {
    const zip = join(folder, 'update.zip')
    await options.download(zip)
    if ((await fileHash(zip, 'sha256', 'hex')) !== options.sha256) {
      throw new Error('The download is damaged: its checksum does not match.')
    }
    const unpacked = join(folder, 'new')
    await tools.run('/usr/bin/ditto', ['-xk', zip, unpacked])
    await rm(zip, { force: true })
    const app = join(unpacked, 'Atrium.app')
    await inspect(app, version, tools)
    return { folder, app, version }
  } catch (error) {
    await rm(folder, { recursive: true, force: true })
    throw error
  }
}

/**
 * Puts the prepared bundle where the app is. Two renames on one disk; when the second fails the
 * old app is put back. The old bundle stays in the temporary folder until the next start,
 * because this process still runs from it.
 */
export async function swapBundle(bundle: string, staged: Staged, tools: SwapTools): Promise<void> {
  const move = tools.rename ?? rename
  // The files were waiting on disk since the download.
  await inspect(staged.app, staged.version, tools)
  const old = join(staged.folder, `old-${basename(bundle)}`)
  await move(bundle, old)
  try {
    await move(staged.app, bundle)
  } catch (error) {
    await move(old, bundle)
    throw error
  }
}

/** Removes what an earlier update left beside the app. */
export async function cleanStaging(bundle: string): Promise<void> {
  const parent = dirname(bundle)
  const names = await readdir(parent).catch(() => [])
  for (const name of names) {
    if (!name.startsWith(PREFIX)) continue
    await rm(join(parent, name), { recursive: true, force: true }).catch(() => undefined)
  }
}
