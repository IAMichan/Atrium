import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { app, shell } from 'electron'
import type { CoreConnection, T3Thread } from '../shared/ipc'
import { checkFiles, saveInto } from './saveMedia'
import { markFromInternet } from './util/fromInternet'
import { t3Link } from './util/t3link'
import { privateTemp } from './util/tempDir'

/**
 * Hands a message to T3 Code, an app for coding agents, when it is on this computer. Only the
 * person starts this, and T3 Code shows the text in its message box without sending it.
 */
const LINK = 't3code://new'
const DATA = join(homedir(), '.t3', 'userdata')
const SHOWN = 12
const KEEP_FILES_MS = 7 * 24 * 60 * 60_000

async function program(): Promise<string | null> {
  // For tests: a program that takes the place of T3 Code. Never in an installed Atrium.
  if (!app.isPackaged && process.env.ATRIUM_T3CODE) return process.env.ATRIUM_T3CODE
  try {
    if (process.platform === 'linux') return app.getApplicationNameForProtocol(LINK) || null
    return (await app.getApplicationInfoForProtocol(LINK)).path || null
  } catch {
    return null // no program for these links
  }
}

/**
 * T3 Code has no way to ask which thread is open, but it keeps when each was last looked at. This
 * reads that list and changes nothing. It is not a documented format: when it is different, there
 * is no list and only "New thread" is left.
 */
export async function t3Threads(): Promise<T3Thread[]> {
  const file = join(DATA, 'statev2.sqlite')
  if (!existsSync(file)) return []
  let db: DatabaseSync | null = null
  try {
    const environment = (await readFile(join(DATA, 'environment-id'), 'utf8')).trim()
    db = new DatabaseSync(file, { readOnly: true, timeout: 300 })
    const rows = db
      .prepare(
        `SELECT t.thread_id AS id, t.title AS title, p.title AS project,
           json_extract(t.payload_json, '$.lastVisitedAt') AS visited
         FROM orchestration_v2_projection_threads t
         LEFT JOIN projection_projects p ON p.project_id = t.project_id
         WHERE t.deleted_at IS NULL AND t.archived_at IS NULL AND visited IS NOT NULL
         ORDER BY visited DESC LIMIT ?`,
      )
      .all(SHOWN)
    return rows.map((r) => ({
      id: String(r.id),
      environment,
      title: String(r.title ?? ''),
      project: String(r.project ?? ''),
    }))
  } catch {
    return []
  } finally {
    db?.close()
  }
}

export const t3Installed = async (): Promise<boolean> => (await program()) !== null

/** An agent reads files by their path, so they get a copy with their own name outside the store. */
export async function t3Files(files: unknown, core: CoreConnection | null): Promise<string[]> {
  const list = checkFiles(files, core)
  if (!core) return []
  const root = await privateTemp(app.getPath('temp'), 'atrium-t3code')
  for (const name of await readdir(root)) {
    const old = await stat(join(root, name)).catch(() => null)
    if (old && Date.now() - old.mtimeMs > KEEP_FILES_MS) {
      await rm(join(root, name), { recursive: true, force: true }).catch(() => undefined)
    }
  }
  const saved = await saveInto(await mkdtemp(join(root, 'files-')), list, core)
  await Promise.all(saved.map((path) => markFromInternet(path)))
  return saved
}

export async function t3Open(prompt: unknown, thread: unknown): Promise<void> {
  const link = t3Link(prompt, thread)
  if (!link) throw new Error('This is too much text for T3 Code. Choose fewer messages.')
  const path = await program()
  if (!path) throw new Error('T3 Code is not installed on this computer.')
  if (process.platform !== 'win32') return shell.openExternal(link)
  // Windows cuts links at about 2,000 characters when it opens them itself.
  await new Promise<void>((resolve, reject) => {
    const child = spawn(path, [link], { detached: true, stdio: 'ignore' })
    child.once('error', () => reject(new Error('Could not open T3 Code.')))
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}
