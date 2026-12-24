import { createReadStream, createWriteStream } from 'node:fs'
import { rename, rm, stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { dialog, net, type BrowserWindow } from 'electron'
import type { BackupParams, BackupResult, CoreConnection } from '../shared/ipc'
import { locale, mt } from './lang'
import { backupName, passwordProblem } from './util/backup'

const filters = () => [{ name: mt('Atrium backup'), extensions: ['atrium-backup'] }]

function needCore(core: CoreConnection | null): CoreConnection {
  if (!core) throw new Error('Atrium is still starting. Try again in a moment.')
  return core
}

export async function problemOf(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: string } }
    return body.error?.message ?? fallback
  } catch {
    return fallback
  }
}

/**
 * Asks where to save and streams an encrypted backup there. It is written next to the chosen name
 * first, so an earlier backup is only replaced by a whole one. Null when cancelled.
 */
export async function makeBackup(
  params: unknown,
  connection: CoreConnection | null,
  parent: BrowserWindow | null,
): Promise<BackupResult | null> {
  const p = params as Partial<BackupParams> | null
  const problem = passwordProblem(p?.password)
  if (problem || !p) throw new Error(problem ?? 'Type a password.')
  const core = needCore(connection)
  const options = { defaultPath: backupName(new Date()), filters: filters() }
  const chosen = parent
    ? await dialog.showSaveDialog(parent, options)
    : await dialog.showSaveDialog(options)
  if (chosen.canceled || !chosen.filePath) return null

  const part = `${chosen.filePath}.part`
  try {
    const response = await net.fetch(`${core.baseUrl}/v1/backup`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${core.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: p.password, media: p.media === true }),
      redirect: 'manual',
    })
    if (response.status !== 200 || !response.body) {
      throw new Error(await problemOf(response, 'The backup could not be made.'))
    }
    await pipeline(
      Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
      createWriteStream(part, { mode: 0o600 }),
    )
    await rename(part, chosen.filePath)
  } catch (error) {
    await rm(part, { force: true })
    throw error
  }
  return { path: chosen.filePath, bytes: (await stat(chosen.filePath)).size }
}

/**
 * Asks for a backup file, has the core check all of it, and asks once more before it takes the
 * place of what is here. The question is a native one, so a page cannot answer it. Returns true
 * when the core starts again with the backup, false when the person thinks again.
 */
export async function restoreBackup(
  password: unknown,
  connection: CoreConnection | null,
  parent: BrowserWindow | null,
  restartCore: () => Promise<void>,
): Promise<boolean> {
  if (typeof password !== 'string' || !password) throw new Error('Type the password first.')
  const core = needCore(connection)
  const pick = { properties: ['openFile' as const], filters: filters() }
  const chosen = parent
    ? await dialog.showOpenDialog(parent, pick)
    : await dialog.showOpenDialog(pick)
  const file = chosen.filePaths[0]
  if (chosen.canceled || !file) return false

  const auth = { Authorization: `Bearer ${core.token}` }
  const response = await fetch(`${core.baseUrl}/v1/restore`, {
    method: 'POST',
    headers: {
      ...auth,
      'Content-Type': 'application/octet-stream',
      'X-Backup-Password': Buffer.from(password, 'utf8').toString('base64'),
    },
    body: Readable.toWeb(createReadStream(file)) as unknown as ReadableStream,
    duplex: 'half',
  } as RequestInit)
  if (response.status !== 200) {
    throw new Error(await problemOf(response, 'This backup could not be read.'))
  }
  const info = (await response.json()) as { made_at: number; media: boolean }
  const question = {
    type: 'warning' as const,
    title: mt('Restore a backup'),
    message: mt(
      'Replace everything in Atrium with the backup of {0}?',
      new Date(info.made_at).toLocaleString(locale()),
    ),
    detail: [
      mt('Your chats and accounts go back to that moment.'),
      ...(info.media ? [] : [mt('The backup has no photos and files, so the ones here stay.')]),
      mt('What is here now is kept in a “before-restore” folder in the data folder.'),
    ].join(' '),
    buttons: [mt('Cancel'), mt('Restore')],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  }
  const { response: answer } = parent
    ? await dialog.showMessageBox(parent, question)
    : await dialog.showMessageBox(question)
  if (answer !== 1) {
    await fetch(`${core.baseUrl}/v1/restore`, { method: 'DELETE', headers: auth })
    return false
  }
  await restartCore()
  return true
}
