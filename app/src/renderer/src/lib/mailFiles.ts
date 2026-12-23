/**
 * The files of mail that is being written. They are too large for localStorage, where the text is,
 * so they go in a small database of their own. Everything here is best effort.
 */
const NAME = 'atrium-mail'
const STORE = 'files'

function run<T>(
  mode: IDBTransactionMode,
  act: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | undefined> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(undefined)
    const open = indexedDB.open(NAME, 1)
    open.onupgradeneeded = () => open.result.createObjectStore(STORE)
    open.onerror = () => resolve(undefined)
    open.onsuccess = () => {
      const db = open.result
      const done = (value?: T): void => {
        db.close()
        resolve(value)
      }
      try {
        const request = act(db.transaction(STORE, mode).objectStore(STORE))
        request.onsuccess = () => done(request.result)
        request.onerror = () => done()
      } catch {
        done()
      }
    }
  })
}

export const saveMailFiles = (draftId: string, files: File[]): Promise<unknown> =>
  files.length > 0
    ? run('readwrite', (s) => s.put(files, draftId))
    : run('readwrite', (s) => s.delete(draftId))

/** The files of these drafts; what belongs to a draft that is gone is removed. */
export async function loadMailFiles(draftIds: readonly string[]): Promise<Map<string, File[]>> {
  const out = new Map<string, File[]>()
  const keys = (await run('readonly', (s) => s.getAllKeys())) ?? []
  for (const key of keys) {
    const id = String(key)
    if (!draftIds.includes(id)) {
      await run('readwrite', (s) => s.delete(key))
      continue
    }
    const files = (await run('readonly', (s) => s.get(key))) as unknown
    if (Array.isArray(files)) out.set(id, files as File[])
  }
  return out
}
