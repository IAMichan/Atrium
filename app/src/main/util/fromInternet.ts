import { execFile } from 'node:child_process'
import { writeFile } from 'node:fs/promises'

/** What macOS keeps with a downloaded file: that it asks before the first start, when and by what. */
export const quarantine = (now: number): string =>
  `0081;${Math.floor(now / 1000).toString(16)};Atrium;`

/**
 * Tells the computer that a file came from somebody else, as a browser does. Windows then warns before
 * a program in it starts and Office opens it without macros; macOS asks first. Not every disk can keep
 * this, so it never fails.
 */
export async function markFromInternet(path: string, platform = process.platform): Promise<void> {
  if (platform === 'win32') {
    await writeFile(`${path}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n').catch(
      () => undefined,
    )
  } else if (platform === 'darwin') {
    await new Promise<void>((done) => {
      const args = ['-w', 'com.apple.quarantine', quarantine(Date.now()), path]
      execFile('/usr/bin/xattr', args, { timeout: 5000 }, () => done())
    })
  }
}
