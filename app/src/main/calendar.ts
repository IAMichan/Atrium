import { randomUUID } from 'node:crypto'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, shell } from 'electron'
import type { CalendarEvent } from '../shared/ipc'
import { calendarFile } from './util/ics'

/** Opens an appointment in the calendar app of the computer. Nothing is saved until you do so there. */
export async function openEvent(value: unknown): Promise<void> {
  const e = value as Partial<CalendarEvent> | null
  if (
    !e ||
    typeof e.title !== 'string' ||
    typeof e.notes !== 'string' ||
    typeof e.start !== 'number' ||
    Number.isNaN(new Date(e.start).getTime())
  )
    throw new Error('Not an appointment.')
  const dir = join(app.getPath('temp'), 'atrium-calendar')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  // The calendar has read the ones before by now.
  for (const name of await readdir(dir))
    await rm(join(dir, name), { force: true }).catch(() => undefined)
  const id = randomUUID()
  const file = join(dir, `${id}.ics`)
  const event = { title: e.title.slice(0, 200), notes: e.notes.slice(0, 4000), start: e.start }
  await writeFile(file, calendarFile(event, `${id}@atrium`, Date.now()), { mode: 0o600 })
  if (await shell.openPath(file)) throw new Error('There is no calendar app that opens this.')
}
