import { lstat, mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * A folder for copies of files of the person, under the temporary files. On a computer with several
 * people everybody can make something there first: when it is not a folder of this person alone, a
 * new one with another name comes in its place.
 */
export async function privateTemp(root: string, name: string): Promise<string> {
  const dir = join(root, name)
  try {
    await mkdir(dir, { mode: 0o700 })
    return dir
  } catch {
    const info = await lstat(dir).catch(() => null)
    const own =
      process.platform === 'win32' ||
      (info?.uid === process.getuid?.() && ((info?.mode ?? 0o777) & 0o077) === 0)
    if (info?.isDirectory() && own) return dir
  }
  return mkdtemp(`${dir}-`)
}
