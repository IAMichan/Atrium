import { randomUUID } from 'node:crypto'
import { readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, shell } from 'electron'
import { calendarFile, readEvent } from '../shared/ics'
import { privateTemp } from './util/tempDir'

/** Opens an appointment in the calendar app of the computer. Nothing is saved until you do so there. */
export async function openEvent(value: unknown): Promise<void> {
  const event = readEvent(value)
  if (!event) throw new Error('Not an appointment.')
  const dir = await privateTemp(app.getPath('temp'), 'atrium-calendar')
  // The calendar has read the ones before by now.
  for (const name of await readdir(dir))
    await rm(join(dir, name), { force: true }).catch(() => undefined)
  const id = randomUUID()
  const file = join(dir, `${id}.ics`)
  await writeFile(file, calendarFile(event, `${id}@atrium`, Date.now()), { mode: 0o600 })
  if (await shell.openPath(file)) throw new Error('There is no calendar app that opens this.')
}
