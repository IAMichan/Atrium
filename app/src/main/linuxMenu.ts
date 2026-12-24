import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import { ENTRY_NAME, entryPlaces, menuEntry, writesEntry } from './util/linux'

/**
 * Puts an AppImage in the menu of the desktop. Without an entry a launcher does not know Atrium,
 * the window has no icon under Wayland, and it cannot be the program for mail addresses.
 */
export async function addToMenu(): Promise<void> {
  const image = process.env.APPIMAGE
  if (process.platform !== 'linux' || !app.isPackaged || !image) return
  const { entry, icon } = entryPlaces(process.env, homedir())
  const made = join(app.getPath('userData'), 'menu-entry')
  const wanted = menuEntry(image, icon)
  const current = await readFile(entry, 'utf8').catch(() => null)
  const installed = ['/usr/share', '/usr/local/share'].some((dir) =>
    existsSync(join(dir, 'applications', `${ENTRY_NAME}.desktop`)),
  )
  if (!writesEntry({ current, wanted, installed, madeBefore: existsSync(made) })) return
  await mkdir(dirname(icon), { recursive: true })
  await copyFile(join(process.resourcesPath, 'resources', 'icon.png'), icon)
  await mkdir(dirname(entry), { recursive: true })
  await writeFile(entry, wanted)
  await writeFile(made, '')
  // Desktops find the files that Atrium opens in a list that this makes. Not every system has it.
  execFile('update-desktop-database', [dirname(entry)], () => undefined)
}
